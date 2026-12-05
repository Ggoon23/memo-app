// 앱 시작 순서: 기기 캐시 → 로그인 확인 → 서비스 워커 등록 → 동기화 → 실시간 신호
import type { MeResponse } from '@memo/shared';
import { api, isNetworkError } from './api.ts';
import { restoreLocal, setMe, syncNow } from './data.ts';
import { startLive } from './live.ts';

export type BootState = 'ready' | 'offline' | 'error';

let applyUpdate: (() => void) | null = null;
const updateListeners = new Set<() => void>();
/** 새 버전이 준비되면 불린다. "새 버전이 있어요 · 새로 고침" 안내에 쓴다. */
export function onUpdateReady(fn: () => void): () => void {
  updateListeners.add(fn);
  return () => updateListeners.delete(fn);
}
export function reloadToUpdate() {
  applyUpdate?.();
}

async function registerServiceWorker() {
  // 개발 서버에서는 서비스 워커를 쓰지 않는다.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const { registerSW } = await import('virtual:pwa-register');
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      applyUpdate = () => void update(true);
      for (const fn of updateListeners) fn();
    },
  });
}

function applyUserColors(me: MeResponse) {
  // a·b는 "나/상대"가 아니라 사용자 id 순서다. 두 폰에서 같은 사람이 같은 색으로 보인다.
  const style = document.documentElement.style;
  const users = [me.me, me.partner].filter((u) => u != null).sort((a, b) => a.id.localeCompare(b.id));
  if (users[0]) style.setProperty('--color-user-a', users[0].color);
  if (users[1]) style.setProperty('--color-user-b', users[1].color);
}

export async function boot(): Promise<BootState> {
  const cachedMe = await restoreLocal();
  try {
    const me = await api<MeResponse>('/api/me');
    setMe(me);
    applyUserColors(me);
  } catch (e) {
    // 401은 api()가 이미 /invite로 보냈다.
    if (!isNetworkError(e)) return 'error';
    if (!cachedMe) return 'error';
    applyUserColors(cachedMe);
    startLive({ syncOnOpen: true });
    return 'offline';
  }
  void registerServiceWorker();
  void syncNow().catch(() => {});
  startLive();
  return 'ready';
}
