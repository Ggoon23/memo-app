// 화면 아래에 잠깐 뜨는 알림. "저장하지 못했어요", 기프티콘 "되돌리기" 등(계획서 8장, 8.4절).
export interface ToastMessage {
  id: number;
  text: string;
  /** 누를 수 있는 버튼(예: 되돌리기) */
  action?: { label: string; run: () => void };
  /** 보여주는 시간(밀리초) */
  durationMs: number;
}

type Listener = (list: ToastMessage[]) => void;

let seq = 0;
let list: ToastMessage[] = [];
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn(list);
}

export function toast(text: string, opts: { action?: ToastMessage['action']; durationMs?: number } = {}): () => void {
  const msg: ToastMessage = { id: ++seq, text, action: opts.action, durationMs: opts.durationMs ?? 3000 };
  // 한 번에 하나만 보인다. 새 알림이 오면 이전 것을 바꾼다.
  list = [msg];
  emit();
  const timer = setTimeout(() => dismiss(msg.id), msg.durationMs);
  return () => {
    clearTimeout(timer);
    dismiss(msg.id);
  };
}

export function dismiss(id: number) {
  const next = list.filter((m) => m.id !== id);
  if (next.length === list.length) return;
  list = next;
  emit();
}

export function onToasts(fn: Listener): () => void {
  listeners.add(fn);
  fn(list);
  return () => listeners.delete(fn);
}
