// 화면 이동 도우미와 앱 전역의 작은 상태(+ 시트, 메모 탭 칩).
import { useSyncExternalStore } from 'react';
import { navigate } from 'wouter/use-browser-location';

export { navigate };

/** 뒤로 가기. 앱 안에서 이동한 기록이 없으면(알림으로 바로 연 경우 등) fallback으로 간다. */
export function goBack(fallback: string) {
  if ((history.state as { inApp?: boolean } | null)?.inApp) history.back();
  else navigate(fallback, { replace: true });
}

/** 앱 안 이동. 뒤로 가기가 앱 안으로 돌아오도록 표시를 남긴다. */
export function go(to: string, opts: { replace?: boolean } = {}) {
  navigate(to, { replace: opts.replace, state: { inApp: true } });
}

// ── 작은 전역 상태 ──

function store<T>(initial: T, persistKey?: string) {
  let value: T = initial;
  if (persistKey) {
    try {
      const raw = localStorage.getItem(persistKey);
      if (raw != null) value = JSON.parse(raw) as T;
    } catch {
      // 저장소를 못 쓰면 기본값
    }
  }
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      if (persistKey) {
        try {
          localStorage.setItem(persistKey, JSON.stringify(next));
        } catch {
          // 무시
        }
      }
      for (const fn of listeners) fn();
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type MemoChip = 'all' | 'todo' | 'shopping' | 'note';
export const memoChip = store<MemoChip>('todo', 'memoChip');
export function useMemoChip(): MemoChip {
  return useSyncExternalStore(memoChip.subscribe, memoChip.get);
}

/** + 버튼의 종류 선택 시트(Figma B3) */
export const newSheet = store(false);
export function useNewSheet(): boolean {
  return useSyncExternalStore(newSheet.subscribe, newSheet.get);
}

/** + 버튼(계획서 7.1절): 메모 탭의 할 일·장보기·메모면 바로 작성, 기프티콘 탭이면 등록, 나머지는 시트. */
export function pressPlus(location: string) {
  if (location === '/') {
    const chip = memoChip.get();
    if (chip === 'todo') return go('/new/todo');
    if (chip === 'shopping') return go('/new/shopping');
    if (chip === 'note') return go('/new/memo');
  }
  if (location.startsWith('/gifticons')) return go('/new/gifticon');
  newSheet.set(true);
}
