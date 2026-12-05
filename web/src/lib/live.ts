// 실시간 신호(계획서 5.2절 14~18번). 신호에는 데이터가 없고, 받으면 2초 뒤 한 번만 동기화한다.
// invalidate/refetch는 목록이 아닌 '지금 열려 있는 화면'의 데이터에만 쓴다(계획서 6.3절 detail 신호).
import type { ChangeTopic, MeResponse } from '@memo/shared';
import { api, setConnId } from './api.ts';
import { queryClient, setMe, syncNow } from './data.ts';

const DEBOUNCE_MS = 2000;

let source: EventSource | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

type TopicListener = (topics: ChangeTopic[]) => void;
const listeners = new Set<TopicListener>();
/** 상세 화면처럼 특정 신호(detail:<id>, activity 등)를 따로 듣고 싶을 때 쓴다. */
export function onTopics(fn: TopicListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function scheduleSync() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void syncNow().catch(() => {});
  }, DEBOUNCE_MS);
}

// 목록 밖 데이터: 지금 화면에 떠 있는(active) 것만 다시 받는다. 열려 있지 않으면 다음에 열 때 받는다.
const pendingTopics = new Set<string>();
let pageTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePageRefresh(topics: ChangeTopic[]) {
  for (const t of topics) pendingTopics.add(t);
  if (pageTimer) return;
  pageTimer = setTimeout(() => {
    pageTimer = null;
    const topicsNow = [...pendingTopics];
    pendingTopics.clear();
    const active = { type: 'active' as const };
    for (const t of topicsNow) {
      if (t.startsWith('detail:')) void queryClient.refetchQueries({ queryKey: ['detail', t.slice(7)], ...active });
      else if (t === 'brands') void queryClient.refetchQueries({ queryKey: ['brands'], ...active });
      else if (t === 'calendar') void queryClient.invalidateQueries({ queryKey: ['calendar'], refetchType: 'active' });
      else if (t === 'activity') {
        void refreshMe();
        void queryClient.refetchQueries({ queryKey: ['activity'], ...active });
      } else if (t === 'gifticons') void queryClient.refetchQueries({ queryKey: ['usedGifticons'], ...active });
      else if (t === 'lists') void queryClient.refetchQueries({ queryKey: ['pastLists'], ...active });
      else if (t === 'items') void queryClient.refetchQueries({ queryKey: ['archive'], ...active });
    }
  }, DEBOUNCE_MS);
}

/** 빨간 점(상대의 새 활동)만 다시 확인한다. */
async function refreshMe() {
  try {
    setMe(await api<MeResponse>('/api/me'));
  } catch {
    // 오프라인이면 다음에 앱을 열 때 맞춘다.
  }
}

/** 처음 붙을 때도 동기화할지. 오프라인으로 시작했으면 첫 동기화를 아직 못 했다. */
let syncOnFirstOpen = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function connect() {
  if (source || document.visibilityState !== 'visible') return;
  let openedOnce = syncOnFirstOpen;
  const es = new EventSource('/api/events');
  source = es;
  es.onopen = () => {
    // 끊겼다 다시 붙은 경우 그 사이 신호를 놓쳤을 수 있다.
    if (openedOnce) scheduleSync();
    openedOnce = true;
    syncOnFirstOpen = false;
  };
  es.onerror = () => {
    // 서버가 오류로 답하면(배포·재시작 중) 브라우저가 다시 붙지 않는다. 잠시 뒤 직접 다시 붙는다.
    if (es.readyState !== EventSource.CLOSED || source !== es) return;
    source = null;
    syncOnFirstOpen = true;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, 15_000);
  };
  es.onmessage = (e) => {
    const msg = JSON.parse(e.data as string) as { conn?: string; t?: ChangeTopic[] };
    if (msg.conn) setConnId(msg.conn);
    if (msg.t) {
      if (msg.t.some((t) => t === 'items' || t === 'lists' || t === 'gifticons')) scheduleSync();
      schedulePageRefresh(msg.t);
      for (const fn of listeners) fn(msg.t);
    }
  };
}

function disconnect() {
  source?.close();
  source = null;
  setConnId(null);
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/** 앱이 화면에 보일 때만 연결한다. 다시 보이면 동기화 한 번 뒤 연결한다. */
export function startLive(opts: { syncOnOpen?: boolean } = {}) {
  if (opts.syncOnOpen) syncOnFirstOpen = true;
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void syncNow().catch(() => {});
      connect();
    } else {
      disconnect();
    }
  });
  connect();
}
