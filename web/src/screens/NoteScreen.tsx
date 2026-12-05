// 메모 작성과 편집(D1). 계획서 8.3절: 2초 멈추면 바뀐 칸만 저장, 나갈 때도 저장, 상대 수정은 덮어쓰지 않고 안내만.
import { Check, Pin, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditBar, EmptyState, LinkText } from '../components/ui.tsx';
import { createNote, deleteItem, editItem } from '../lib/actions.ts';
import { getData, useData, useMe } from '../lib/data.ts';
import { clearDraft, readDraft, saveDraft, useDraft } from '../lib/draft.ts';
import { ago } from '../lib/format.ts';
import { goBack } from '../lib/nav.ts';
import { useItemDetail } from '../lib/queries.ts';

const AUTOSAVE_MS = 2000;

interface NoteDraft {
  noteId: string | null;
  loaded: boolean;
  title: string;
  body: string;
  pinned: boolean;
  /** 마지막으로 서버와 같았던 값 */
  base: { title: string; body: string };
  /** 기준으로 삼은 서버 수정 시각 */
  baseAt: number;
}

const isDirty = (d: NoteDraft) => d.title !== d.base.title || d.body !== d.base.body;

/** 메모별 저장 줄. 화면이 다시 만들어져도(폴드 전환) 저장이 겹치지 않고 차례로 돈다. */
const saveQueue = new Map<string, Promise<boolean>>();

export function NoteScreen({ id }: { id?: string }) {
  const key = `note:${id ?? 'new'}`;
  // 새로 들어왔을 때, 예전에 열었다 나간 값이 이미 저장된 것이면 버리고 최신을 받는다. 저장 못 한 글만 되살린다.
  const [draft, setDraft] = useDraft<NoteDraft>(key, () => ({
    noteId: id ?? null, loaded: !id, title: '', body: '', pinned: false, base: { title: '', body: '' }, baseAt: 0,
  }), (saved) => !isDirty(saved));
  const me = useMe();
  const data = useData();
  const detail = useItemDetail(draft.noteId);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [remote, setRemote] = useState<{ title: string; body: string; at: number } | null>(null);
  const [editingBody, setEditingBody] = useState(!id);
  const [retry, setRetry] = useState(0);
  const leaving = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;
  const detailItem = useRef(detail.data?.item);
  detailItem.current = detail.data?.item;

  // 처음 열 때 본문 전체를 받아 채운다. 캐시에 남은 옛 내용이 아니라 방금 받은 것만 쓴다.
  useEffect(() => {
    const d = detail.data;
    if (!d || d.item.type !== 'note' || detail.isFetching) return;
    const cur = latest.current;
    if (!cur.loaded) {
      const v = { title: d.item.title, body: d.body ?? '' };
      setDraft({ ...cur, loaded: true, ...v, pinned: d.item.pinned, base: v, baseAt: d.item.updatedAt });
      return;
    }
    // 상대가 바꿨다는 신호로 다시 받은 경우
    if (d.item.updatedAt > cur.baseAt && d.item.updatedBy !== me?.me.id) {
      const v = { title: d.item.title, body: d.body ?? '' };
      if (v.title === cur.base.title && v.body === cur.base.body) return;
      if (isDirty(cur)) setRemote({ ...v, at: d.item.updatedAt });
      else setDraft({ ...cur, ...v, base: v, baseAt: d.item.updatedAt, pinned: d.item.pinned });
    }
  }, [detail.data, detail.isFetching, me, setDraft]);

  /** 바뀐 칸만 저장한다. 저장했거나 저장할 것이 없으면 true, 실패하면 false. */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    let cur = latest.current;
    // 같은 메모의 다른 화면(폴드 전환 전의 화면)이 먼저 저장했으면 그 결과를 이어받는다.
    const stored = readDraft<NoteDraft>(key);
    if (stored && stored.noteId && (!cur.noteId || stored.baseAt > cur.baseAt)) {
      cur = { ...cur, noteId: stored.noteId, base: stored.base, baseAt: stored.baseAt };
    }
    if (!cur.loaded || !isDirty(cur)) return true;
    const changed: { title?: string; body?: string } = {};
    if (cur.title !== cur.base.title) changed.title = cur.title;
    if (cur.body !== cur.base.body) changed.body = cur.body;
    let noteId = cur.noteId;
    if (!noteId) {
      // 제목과 본문이 모두 비어 있으면 저장하지 않는다.
      if (!cur.title.trim() && !cur.body.trim()) return true;
      noteId = await createNote({ title: cur.title, body: cur.body, pinned: cur.pinned });
      if (!noteId) return false;
    } else {
      const item = getData().items[noteId] ?? detailItem.current;
      if (!item) return false;
      if (!(await editItem(item, changed))) return false;
    }
    // 기준 시각은 서버가 돌려준 수정 시각을 쓴다(기기 시계가 틀려도 상대 수정을 제대로 가린다).
    const saved = { noteId, base: { title: cur.title, body: cur.body }, baseAt: getData().items[noteId]?.updatedAt ?? Date.now() };
    // 화면이 이미 닫혔어도 저장소에는 "저장됨"으로 남긴다(다음에 열 때 낡은 값이 되살아나지 않게).
    saveDraft(key, { ...latest.current, ...saved });
    setDraft((d) => ({ ...d, ...saved }));
    setSavedAt(Date.now());
    // 내 글을 저장했으면 상대 수정 안내는 내린다(이제 서버에는 내 글이 있다).
    setRemote(null);
    return true;
  }, [key, setDraft]);

  /** 앞선 저장이 끝난 뒤 이어서 저장한다(저장 중에 더 쓴 글자도 놓치지 않는다). */
  const flush = useCallback((): Promise<boolean> => {
    const next = (saveQueue.get(key) ?? Promise.resolve(true)).then(saveOnce, saveOnce).catch(() => false);
    saveQueue.set(key, next);
    void next.then((ok) => {
      if (saveQueue.get(key) === next) saveQueue.delete(key);
      // 실패하면 잠시 뒤 다시 해 본다.
      if (!ok) setTimeout(() => setRetry((n) => n + 1), 8000);
    });
    return next;
  }, [key, saveOnce]);

  // 입력이 2초 멈추면 저장. 상대 수정 안내가 떠 있는 동안은 고르기 전까지 기다린다.
  const dirty = isDirty(draft);
  useEffect(() => {
    if (!dirty || remote) return;
    const t = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft.title, draft.body, dirty, remote, retry, flush]);

  // 화면을 나가거나 앱을 내리면 저장
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void flush();
    };
  }, [flush]);

  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    const ok = await flush();
    leaving.current = false;
    // 저장하지 못했으면 나가지 않는다(글이 사라지지 않게). 안내는 저장 쪽에서 띄운다.
    if (!ok) return;
    clearDraft(key);
    goBack('/');
  };

  const item = draft.noteId ? data.items[draft.noteId] : undefined;
  if (id && !item && detail.isError) {
    return (
      <div className="flex min-h-full flex-col">
        <EditBar title="메모" onCancel={() => goBack('/')} />
        <div className="p-(--space-16)"><EmptyState title="삭제된 메모예요" hint="휴지통에서 복원할 수 있어요" /></div>
      </div>
    );
  }

  const setPinned = (pinned: boolean) => {
    setDraft((d) => ({ ...d, pinned }));
    if (item) void editItem(item, { pinned });
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <EditBar title={id ? '메모' : '새 메모'} onCancel={() => void leave()} onSave={() => void leave()} saveLabel="완료" />
      {remote && (
        <button
          type="button"
          className="mx-(--space-16) mb-(--space-8) rounded-md bg-warn-bg px-(--space-16) py-(--space-12) text-left text-[14px] text-warn-text"
          onClick={() => {
            setDraft((d) => ({ ...d, title: remote.title, body: remote.body, base: { title: remote.title, body: remote.body }, baseAt: remote.at }));
            setRemote(null);
          }}
        >
          상대가 이 메모를 수정했어요 · <b>불러오기</b>
        </button>
      )}
      <div className="flex flex-1 flex-col gap-(--space-8) px-(--space-20) pb-(--space-16)">
        <input
          value={draft.title}
          onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
          placeholder="제목"
          aria-label="제목"
          disabled={!draft.loaded}
          className="bg-transparent text-[24px] font-bold leading-[1.4] outline-none placeholder:text-text-muted"
        />
        <p className="flex min-h-5 items-center gap-(--space-4) text-[12px] text-text-muted">
          {!draft.loaded ? '불러오는 중…' : dirty ? '저장 대기 중…' : savedAt ? (
            <>
              <Check size={14} strokeWidth={2.5} className="text-accent" aria-hidden /> 자동 저장됨 · {ago(savedAt)}
            </>
          ) : item ? `${ago(item.updatedAt)} 수정` : ''}
        </p>
        {editingBody || !draft.body ? (
          <textarea
            autoFocus={editingBody && !!id}
            value={draft.body}
            onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
            onBlur={() => draft.body && setEditingBody(false)}
            placeholder="내용"
            aria-label="내용"
            disabled={!draft.loaded}
            className="min-h-[50vh] w-full flex-1 resize-none bg-transparent text-[16px] leading-[1.5] outline-none placeholder:text-text-muted"
          />
        ) : (
          // 읽기 상태: 주소가 링크로 눌린다. 글자를 누르면 편집으로 바뀐다.
          <div
            role="textbox"
            tabIndex={0}
            aria-label="내용 (누르면 편집)"
            onClick={(e) => !(e.target as HTMLElement).closest('a') && setEditingBody(true)}
            onKeyDown={(e) => e.key === 'Enter' && setEditingBody(true)}
            className="min-h-[50vh] flex-1 cursor-text text-[16px] leading-[1.5]"
          >
            <LinkText text={draft.body} />
          </div>
        )}
      </div>
      <div className="sticky bottom-0 flex items-center justify-between border-t border-border bg-surface-sunken px-(--space-16) py-(--space-8) pb-[calc(var(--space-8)+env(safe-area-inset-bottom))]">
        <button type="button" aria-pressed={draft.pinned} onClick={() => setPinned(!draft.pinned)} className={`flex min-h-11 items-center gap-(--space-8) text-[14px] ${draft.pinned ? 'font-bold text-accent' : 'text-text'}`}>
          <Pin size={20} strokeWidth={1.8} aria-hidden /> {draft.pinned ? '고정됨' : '상단 고정'}
        </button>
        <button
          type="button"
          aria-label="삭제"
          className="-mr-2 flex size-11 items-center justify-center"
          onClick={() => {
            if (!item) {
              clearDraft(key);
              setDraft((d) => ({ ...d, title: '', body: '', base: { title: '', body: '' } }));
              goBack('/');
              return;
            }
            if (!confirm('이 메모를 삭제할까요? 30일 동안 휴지통에 있어요.')) return;
            setDraft((d) => ({ ...d, base: { title: d.title, body: d.body } }));
            latest.current = { ...latest.current, base: { title: latest.current.title, body: latest.current.body } };
            void deleteItem(item);
            clearDraft(key);
            goBack('/');
          }}
        >
          <Trash2 size={20} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
