// 실시간 신호(계획서 5.2절 14~18번). 신호에는 데이터가 없고, 받으면 2초 뒤 한 번만 동기화한다.
import type { ChangeTopic } from '@memo/shared';
import { setConnId } from './api.ts';
import { syncNow } from './data.ts';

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

function connect() {
  if (source || document.visibilityState !== 'visible') return;
  let openedOnce = false;
  const es = new EventSource('/api/events');
  source = es;
  es.onopen = () => {
    // 끊겼다 다시 붙은 경우 그 사이 신호를 놓쳤을 수 있다.
    if (openedOnce) scheduleSync();
    openedOnce = true;
  };
  es.onmessage = (e) => {
    const msg = JSON.parse(e.data as string) as { conn?: string; t?: ChangeTopic[] };
    if (msg.conn) setConnId(msg.conn);
    if (msg.t) {
      scheduleSync();
      for (const fn of listeners) fn(msg.t);
    }
  };
}

function disconnect() {
  source?.close();
  source = null;
  setConnId(null);
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/** 앱이 화면에 보일 때만 연결한다. 다시 보이면 동기화 한 번 뒤 연결한다. */
export function startLive() {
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
