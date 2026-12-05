// 할 일 화면들: 완료 보관함(B2), 상세(B6), 새 할 일과 수정(B4, B5).
import { dueLabel, formatLongDate, groupByDoneWeek, isHttpUrl, kstDate, shortenUrl, todayKST, todoHint } from '@memo/shared';
import type { CandidateInfo, CandidateKind, SyncItem } from '@memo/shared';
import { Calendar, Link2, Pencil, Pin, Plus, SquareCheck, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ListRow } from '../components/cards.tsx';
import {
  ActionSheet, Avatar, BackBar, BottomSheet, Checkbox, Chip, DatePick, EditBar, EmptyState, LinkText, RowGroup, SectionLabel, Toggle,
} from '../components/ui.tsx';
import type { SheetAction } from '../components/ui.tsx';
import {
  addCandidate, chooseCandidate, createTodo, deleteItem, editCandidate, editItem, removeCandidate, setDone, toggleCheck,
} from '../lib/actions.ts';
import type { CandidateDraft } from '../lib/actions.ts';
import { getData, newId, useData } from '../lib/data.ts';
import { clearDraft, useDraft } from '../lib/draft.ts';
import { monthDay } from '../lib/format.ts';
import { goBack, go } from '../lib/nav.ts';
import { useArchive, useItemDetail } from '../lib/queries.ts';
import { toast } from '../lib/toast.ts';
import { usePeople } from '../lib/users.ts';

// ── 완료 보관함(B2) ──

export function TodoArchiveScreen() {
  const archive = useArchive();
  const rows = archive.data?.pages.flatMap((p) => p.rows) ?? [];
  // 보관함에서 체크를 풀면 목록으로 돌아간다. 이 화면에서는 바로 빠지게 한다.
  const [undone, setUndone] = useState<string[]>([]);
  const groups = groupByDoneWeek(rows.filter((r) => !undone.includes(r.id)));
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="완료 보관함" onBack={() => goBack('/')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        <p className="text-[13px] text-text-muted">완료하고 7일이 지난 할 일이에요. 체크를 풀면 할 일로 돌아가요.</p>
        {archive.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
        {archive.isError && <p className="text-[13px] text-danger">불러오지 못했어요</p>}
        {archive.data && groups.length === 0 && <EmptyState title="보관된 할 일이 없어요" />}
        {groups.map((g) => (
          <section key={g.weekStart} className="flex flex-col gap-(--space-12)">
            <SectionLabel>{g.label}</SectionLabel>
            <RowGroup>
              {g.items.map((i) => (
                <ListRow
                  key={i.id}
                  title={i.title}
                  done
                  authorId={i.createdBy}
                  sub={`${formatShort(i)} 완료${i.chosenLabel ? ` · 확정: ${i.chosenLabel}` : ''}`}
                  hint={todoHint({ ...i, chosenLabel: null })}
                  onToggle={() => {
                    setUndone((u) => [...u, i.id]);
                    void setDone(i, false).then((ok) => !ok && setUndone((u) => u.filter((x) => x !== i.id)));
                  }}
                  onOpen={i.hasBody || i.candidateCount > 0 ? () => go(`/todo/${i.id}`) : undefined}
                />
              ))}
            </RowGroup>
          </section>
        ))}
        {archive.hasNextPage && (
          <button type="button" className="min-h-11 text-[14px] font-medium text-accent" onClick={() => void archive.fetchNextPage()}>
            더 보기
          </button>
        )}
      </div>
    </div>
  );
}

function formatShort(i: SyncItem): string {
  const d = kstDate(i.doneAt ?? i.updatedAt);
  const [, m, day] = d.split('-').map(Number);
  const wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(d + 'T00:00:00Z').getUTCDay()];
  return `${m}/${day} (${wd})`;
}

// ── 상세(B6) ──

export function TodoDetailScreen({ id }: { id: string }) {
  const data = useData();
  const people = usePeople();
  const local = data.items[id];
  const detail = useItemDetail(id);
  const d = detail.data;
  const item = local ?? d?.item;
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CandidateInfo | null>(null);
  const [choosing, setChoosing] = useState(false);
  const me = people.me?.id ?? '';
  const today = todayKST();

  if (!item) {
    return (
      <div className="flex min-h-full flex-col">
        <BackBar onBack={() => goBack('/')} />
        <div className="p-(--space-16)">
          {detail.isPending ? <p className="text-text-muted">불러오는 중…</p> : <EmptyState title="삭제된 할 일이에요" hint="휴지통에서 복원할 수 있어요" />}
        </div>
      </div>
    );
  }

  const cands = d?.candidates ?? [];
  const kind: CandidateKind | null = cands[0]?.kind ?? null;
  const chosenId = d?.chosenCandidateId ?? null;
  const both = (c: CandidateInfo) => c.checkedBy.length >= 2;
  const bothList = cands.filter(both);
  const suggest = bothList.length === 1 ? bothList[0]! : null;
  const due = dueLabel(item, today);

  const choose = async (c: CandidateInfo) => {
    let dueDate: string | undefined;
    if (c.kind === 'date' && c.dateValue && c.dateValue !== item.dueDate && confirm(`${c.label}을(를) 마감일로 넣을까요?`)) dueDate = c.dateValue;
    await chooseCandidate(item, c, dueDate);
  };

  const actions: SheetAction[] = [
    { label: '수정', run: () => go(`/todo/${id}/edit`) },
    { label: item.pinned ? '고정 해제' : '상단 고정', run: () => void editItem(item, { pinned: !item.pinned }) },
    ...(chosenId ? [{ label: '확정 취소', run: () => void chooseCandidate(item, null) }] : []),
    {
      label: '삭제', danger: true, run: () => {
        if (!confirm('이 할 일을 삭제할까요? 30일 동안 휴지통에 있어요.')) return;
        void deleteItem(item);
        goBack('/');
      },
    },
  ];

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar onBack={() => goBack('/')} onMenu={() => setMenu(true)} right={item.pinned ? <Pin size={20} strokeWidth={1.8} aria-label="고정됨" className="text-accent" /> : undefined} />
      <div className="flex flex-col gap-(--space-16) px-(--space-20) pb-(--space-24)">
        <div className="flex items-start gap-(--space-12)">
          <span className="mt-[5px] scale-125">
            <Checkbox checked={item.done} onChange={() => void setDone(item, !item.done)} label={item.done ? '완료 취소' : '완료'} />
          </span>
          <h1 className={`min-w-0 flex-1 break-words text-[24px] font-bold leading-[1.4] ${item.done ? 'text-text-muted line-through' : ''}`}>{item.title}</h1>
        </div>
        <div className="-mt-(--space-8) flex flex-wrap items-center gap-(--space-8) text-[13px] text-text-muted">
          <Avatar userId={item.createdBy} size={20} />
          <span>{people.name(item.createdBy)} · {monthDay(kstDate(item.createdAt))}</span>
          {due && <span className={due.overdue ? 'font-medium text-danger' : ''}>· {due.text}</span>}
        </div>
        {d?.body && <LinkText text={d.body} className="text-[15px] leading-[1.5]" />}
        {detail.isError && <p className="text-[13px] text-danger">상세 내용을 불러오지 못했어요</p>}

        {(cands.length > 0 || d) && (
          <section className="flex flex-col gap-(--space-12) rounded-md border border-border bg-surface p-(--space-16)">
            <div className="flex items-center gap-(--space-8)">
              <SquareCheck size={18} strokeWidth={1.8} aria-hidden />
              <h2 className="flex-1 text-[16px] font-bold">후보</h2>
              {kind && <span className="rounded-full bg-surface-sunken px-(--space-8) py-[2px] text-[12px] font-medium text-text-muted">{kind === 'date' ? '날짜' : '텍스트'}</span>}
            </div>
            {cands.map((c) => {
              const mine = c.checkedBy.includes(me);
              const isBoth = both(c);
              const chosen = chosenId === c.id;
              return (
                <div
                  key={c.id}
                  className={`flex items-start gap-(--space-12) rounded-md px-(--space-12) py-(--space-12) ${
                    chosen || isBoth ? 'border-[1.5px] border-accent bg-accent-soft' : 'bg-bg'
                  }`}
                >
                  <span className="mt-[1px]">
                    <Checkbox checked={mine} onChange={() => void toggleCheck(id, c.id)} label={`${c.label} 고르기`} />
                  </span>
                  <button type="button" className="flex min-w-0 flex-1 flex-col gap-[2px] text-left" onClick={() => setEditing(c)}>
                    <span className="break-words text-[16px] leading-[1.4]">{c.label}</span>
                    {(isBoth || chosen || c.note) && (
                      <span className="flex flex-wrap items-center gap-(--space-8) text-[13px]">
                        {chosen ? <span className="font-bold text-accent">확정</span> : isBoth && <span className="font-bold text-accent">둘 다 골랐어요</span>}
                        {c.note && (
                          <span className="flex items-center gap-(--space-4) text-text-muted">
                            <Pencil size={13} aria-hidden /> {c.note}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                  {c.linkUrl && isHttpUrl(c.linkUrl) && (
                    <a href={c.linkUrl} target="_blank" rel="noopener noreferrer" aria-label="링크 열기" className="-m-2 p-2 text-accent">
                      <Link2 size={18} />
                    </a>
                  )}
                  <span className="flex -space-x-1.5">
                    {c.checkedBy.map((u) => (
                      <span key={u} className="rounded-full ring-2 ring-surface">
                        <Avatar userId={u} size={22} />
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
            {adding ? (
              <AddCandidateForm
                kind={kind}
                onCancel={() => setAdding(false)}
                onAdd={(draft) => {
                  void addCandidate(item, draft);
                  setAdding(false);
                }}
              />
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="flex min-h-11 items-center gap-(--space-8) text-[14px] text-text-muted">
                <Plus size={18} aria-hidden /> 후보 추가
              </button>
            )}
            {cands.length >= 2 && !chosenId && (
              <button
                type="button"
                onClick={() => (suggest ? void choose(suggest) : setChoosing(true))}
                className="min-h-12 rounded-md bg-accent text-[16px] font-bold text-on-accent"
              >
                {suggest ? `${suggest.label}로 확정` : '확정할 후보 고르기'}
              </button>
            )}
            {chosenId && <p className="text-[13px] text-text-muted">확정을 바꾸려면 ⋯ 메뉴에서 확정 취소를 눌러 주세요</p>}
            {kind === 'date' && !chosenId && <p className="text-[12px] text-text-muted">확정하면 이 날짜를 마감일로 넣을지 물어봐요</p>}
          </section>
        )}
      </div>

      <ActionSheet open={menu} onClose={() => setMenu(false)} actions={actions} />
      <BottomSheet open={choosing} onClose={() => setChoosing(false)} title="어느 후보로 정할까요?">
        {cands.map((c) => (
          <button
            key={c.id}
            type="button"
            className="flex min-h-12 items-center justify-between border-b border-border text-left text-[16px] last:border-b-0"
            onClick={() => {
              setChoosing(false);
              void choose(c);
            }}
          >
            {c.label}
            <span className="text-[13px] text-text-muted">{c.checkedBy.map((u) => people.name(u)).join(', ')}</span>
          </button>
        ))}
      </BottomSheet>
      <CandidateEditSheet itemId={id} candidate={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function AddCandidateForm({ kind, onAdd, onCancel }: { kind: CandidateKind | null; onAdd: (d: Omit<CandidateDraft, 'id'>) => void; onCancel: () => void }) {
  const [k, setK] = useState<CandidateKind>(kind ?? 'text');
  const [label, setLabel] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const ok = k === 'text' ? label.trim().length > 0 : !!date;
  const submit = () => ok && onAdd({ kind: k, label: k === 'text' ? label.trim() : '', dateValue: k === 'date' ? date : null, linkUrl: null, note: null });
  return (
    <div className="flex flex-col gap-(--space-8) rounded-md bg-bg p-(--space-12)">
      {!kind && (
        <div className="flex gap-(--space-8)">
          <Chip active={k === 'text'} onClick={() => setK('text')}>텍스트</Chip>
          <Chip active={k === 'date'} onClick={() => setK('date')}>날짜</Chip>
        </div>
      )}
      {k === 'text' ? (
        <input
          autoFocus
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder="후보 이름"
          className="min-h-11 rounded-sm bg-surface px-(--space-12) text-[15px] outline-none"
        />
      ) : (
        <DatePick value={date} onChange={setDate} label="후보 날짜">
          <span className="flex min-h-11 w-full items-center gap-(--space-8) rounded-sm bg-surface px-(--space-12) text-[15px]">
            <Calendar size={18} aria-hidden /> {date ? formatLongDate(date) : '날짜 고르기'}
          </span>
        </DatePick>
      )}
      <div className="flex justify-end gap-(--space-12)">
        <button type="button" onClick={onCancel} className="min-h-10 px-2 text-[14px] text-text-muted">취소</button>
        <button type="button" onClick={submit} disabled={!ok} className="min-h-10 px-2 text-[14px] font-bold text-accent disabled:opacity-40">추가</button>
      </div>
    </div>
  );
}

function CandidateEditSheet({ itemId, candidate, onClose }: { itemId: string; candidate: CandidateInfo | null; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!candidate) return;
    setLabel(candidate.label);
    setDate(candidate.dateValue);
    setLink(candidate.linkUrl ?? '');
    setNote(candidate.note ?? '');
  }, [candidate]);
  if (!candidate) return null;
  const linkBad = link.trim() !== '' && !isHttpUrl(link.trim());
  const save = () => {
    if (linkBad) return;
    void editCandidate(itemId, candidate.id, {
      ...(candidate.kind === 'text' ? { label: label.trim() || candidate.label } : { dateValue: date }),
      linkUrl: link.trim() || null,
      note: note.trim() || null,
    });
    onClose();
  };
  return (
    <BottomSheet open onClose={onClose} title="후보 고치기">
      {candidate.kind === 'text' ? (
        <input value={label} onChange={(e) => setLabel(e.target.value)} aria-label="후보 이름" className="min-h-11 rounded-sm bg-surface-sunken px-(--space-12) text-[15px] outline-none" />
      ) : (
        <DatePick value={date} onChange={setDate} label="후보 날짜">
          <span className="flex min-h-11 w-full items-center gap-(--space-8) rounded-sm bg-surface-sunken px-(--space-12) text-[15px]">
            <Calendar size={18} aria-hidden /> {date ? formatLongDate(date) : '날짜 고르기'}
          </span>
        </DatePick>
      )}
      <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="링크 (https://…)" inputMode="url" aria-label="링크" className="min-h-11 rounded-sm bg-surface-sunken px-(--space-12) text-[15px] outline-none" />
      {linkBad && <p className="text-[12px] text-danger">http:// 또는 https://로 시작하는 주소만 넣을 수 있어요</p>}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모" aria-label="메모" className="min-h-11 rounded-sm bg-surface-sunken px-(--space-12) text-[15px] outline-none" />
      <div className="flex items-center justify-between pt-(--space-8)">
        <button
          type="button"
          className="min-h-11 text-[15px] text-danger"
          onClick={() => {
            if (!confirm('이 후보를 지울까요?')) return;
            void removeCandidate(itemId, candidate.id);
            onClose();
          }}
        >
          후보 삭제
        </button>
        <button type="button" onClick={save} className="min-h-11 rounded-md bg-accent px-(--space-20) text-[15px] font-bold text-on-accent">저장</button>
      </div>
    </BottomSheet>
  );
}

// ── 새 할 일과 수정(B4, B5) ──

interface CandRow {
  id: string;
  label: string;
  dateValue: string | null;
  linkUrl: string;
  note: string;
  extra: boolean;
}

interface TodoDraft {
  loaded: boolean;
  title: string;
  /** null이면 설명 칸이 없다 */
  body: string | null;
  due: string | null;
  pinned: boolean;
  /** null이면 후보 칸이 없다 */
  cands: { kind: CandidateKind; rows: CandRow[] } | null;
}

const EMPTY_DRAFT: TodoDraft = { loaded: true, title: '', body: null, due: null, pinned: false, cands: null };

const blankRow = (): CandRow => ({ id: newId(), label: '', dateValue: null, linkUrl: '', note: '', extra: false });

function filled(rows: CandRow[], kind: CandidateKind): CandRow[] {
  return rows.filter((r) => (kind === 'text' ? r.label.trim() : r.dateValue));
}

export function TodoEditScreen({ id }: { id?: string }) {
  const key = id ? `todo:edit:${id}` : 'todo:new';
  // 수정 화면에 새로 들어오면 예전에 열다 만 값은 버린다(낡은 값으로 저장하면 그 사이 추가된 후보가 지워진다).
  const [draft, setDraft] = useDraft<TodoDraft>(key, id ? { ...EMPTY_DRAFT, loaded: false } : EMPTY_DRAFT, id ? () => true : undefined);
  const data = useData();
  const item = id ? data.items[id] : undefined;
  const detail = useItemDetail(id ?? null);
  const [saving, setSaving] = useState(false);

  // 수정: 상세를 받으면 한 번만 채운다(작성 중이던 값이 있으면 그대로 둔다).
  useEffect(() => {
    if (!id || draft.loaded || !detail.data || detail.isFetching) return;
    const d = detail.data;
    const kind = d.candidates[0]?.kind ?? 'text';
    setDraft({
      loaded: true,
      title: d.item.title,
      body: d.body ? d.body : null,
      due: d.item.dueDate,
      pinned: d.item.pinned,
      cands: d.candidates.length
        ? { kind, rows: d.candidates.map((c) => ({ id: c.id, label: c.label, dateValue: c.dateValue, linkUrl: c.linkUrl ?? '', note: c.note ?? '', extra: !!(c.linkUrl || c.note) })) }
        : null,
    });
  }, [id, draft.loaded, detail.data, detail.isFetching, setDraft]);

  const set = (patch: Partial<TodoDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setRow = (rid: string, patch: Partial<CandRow>) =>
    setDraft((d) => (d.cands ? { ...d, cands: { ...d.cands, rows: d.cands.rows.map((r) => (r.id === rid ? { ...r, ...patch } : r)) } } : d));

  const candsOk = !draft.cands || filled(draft.cands.rows, draft.cands.kind).length >= 2 || filled(draft.cands.rows, draft.cands.kind).length === 0;
  const linksOk = !draft.cands || draft.cands.rows.every((r) => !r.linkUrl.trim() || isHttpUrl(r.linkUrl.trim()));
  const canSave = draft.title.trim().length > 0 && candsOk && linksOk && !saving && draft.loaded;

  const leave = () => {
    clearDraft(key);
    goBack(id ? `/todo/${id}` : '/');
  };

  const save = async (andNext = false) => {
    if (!canSave) {
      if (!candsOk) toast('후보는 2개 이상 있어야 저장할 수 있어요');
      return;
    }
    setSaving(true);
    const cands = draft.cands ? filled(draft.cands.rows, draft.cands.kind) : [];
    const toDraft = (r: CandRow, kind: CandidateKind): CandidateDraft => ({
      id: r.id, kind, label: kind === 'text' ? r.label.trim() : '', dateValue: kind === 'date' ? r.dateValue : null,
      linkUrl: r.linkUrl.trim() || null, note: r.note.trim() || null,
    });
    if (!id) {
      const ok = await createTodo({
        title: draft.title, body: draft.body, dueDate: draft.due, pinned: draft.pinned,
        candidates: cands.length >= 2 ? cands.map((r) => toDraft(r, draft.cands!.kind)) : undefined,
      });
      setSaving(false);
      if (!ok) return;
      if (andNext) {
        setDraft({ ...EMPTY_DRAFT, pinned: draft.pinned });
        return;
      }
      leave();
      return;
    }
    // 수정
    const cur = item ?? detail.data?.item;
    if (!cur) return setSaving(false);
    // 저장하지 못했으면 화면에 그대로 둔다(안내는 저장 쪽에서 띄운다).
    if (!(await editItem(cur, { title: draft.title.trim(), body: draft.body?.trim() ? draft.body : null, dueDate: draft.due, pinned: draft.pinned }))) return setSaving(false);
    const before = detail.data?.candidates ?? [];
    const kind = draft.cands?.kind ?? 'text';
    const keep = new Map(cands.map((r) => [r.id, r]));
    for (const c of before) {
      const r = keep.get(c.id);
      if (!r || c.kind !== kind) await removeCandidate(cur.id, c.id);
      else {
        const next = toDraft(r, kind);
        if ((kind === 'text' && next.label !== c.label) || next.dateValue !== c.dateValue || next.linkUrl !== c.linkUrl || next.note !== c.note) {
          await editCandidate(cur.id, c.id, kind === 'text'
            ? { label: next.label, linkUrl: next.linkUrl, note: next.note }
            : { dateValue: next.dateValue, linkUrl: next.linkUrl, note: next.note });
        }
      }
    }
    const beforeIds = new Set(before.filter((c) => c.kind === kind).map((c) => c.id));
    for (const r of cands) if (!beforeIds.has(r.id)) await addCandidate(getData().items[cur.id] ?? cur, toDraft(r, kind));
    setSaving(false);
    leave();
  };

  const changeKind = (kind: CandidateKind) => {
    if (!draft.cands || draft.cands.kind === kind) return;
    const has = filled(draft.cands.rows, draft.cands.kind).length > 0;
    if (has && !confirm('종류를 바꾸면 입력한 후보가 지워져요. 바꿀까요?')) return;
    set({ cands: { kind, rows: [blankRow(), blankRow()] } });
  };

  const nothingAdded = draft.body == null && draft.cands == null;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <EditBar title={id ? '할 일 수정' : '새 할 일'} onCancel={leave} onSave={() => void save()} saveDisabled={!canSave} />
      <div className="flex flex-col gap-(--space-16) px-(--space-20) pb-(--space-24)">
        {(draft.body == null || draft.cands == null) && (
          <div className="flex gap-(--space-8)">
            {draft.body == null && (
              <AddPill onClick={() => set({ body: '' })}>설명 추가</AddPill>
            )}
            {draft.cands == null && (
              <AddPill onClick={() => set({ cands: { kind: 'text', rows: [blankRow(), blankRow()] } })}>후보 추가</AddPill>
            )}
          </div>
        )}
        <input
          autoFocus={!id}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void save(!id && nothingAdded);
          }}
          enterKeyHint={!id && nothingAdded ? 'next' : 'done'}
          placeholder="할 일"
          aria-label="제목"
          className="bg-transparent text-[22px] font-bold leading-[1.4] outline-none placeholder:text-text-muted"
        />
        {!id && nothingAdded && <p className="-mt-(--space-8) text-[13px] text-text-muted">엔터를 누르면 저장하고 다음 항목을 바로 입력할 수 있어요</p>}

        {draft.body != null && (
          <div className="relative rounded-md bg-surface-sunken p-(--space-16)">
            <textarea
              value={draft.body}
              onChange={(e) => set({ body: e.target.value })}
              placeholder="설명 (주소를 넣으면 링크가 돼요)"
              aria-label="설명"
              rows={3}
              className="w-full resize-none bg-transparent pr-8 text-[15px] leading-[1.5] outline-none placeholder:text-text-muted [field-sizing:content]"
            />
            <button type="button" aria-label="설명 없애기" onClick={() => set({ body: null })} className="absolute top-2 right-2 p-2 text-text-muted">
              <X size={18} />
            </button>
          </div>
        )}

        <div className="flex flex-col overflow-hidden rounded-md bg-surface-sunken">
          <div className="flex min-h-[60px] items-center gap-(--space-12) px-(--space-16)">
            <Calendar size={20} strokeWidth={1.8} aria-hidden />
            <span className="flex-1 text-[15px]">마감일</span>
            {draft.due && (
              <button type="button" onClick={() => set({ due: null })} className="text-[13px] text-text-muted">지우기</button>
            )}
            <DatePick value={draft.due} onChange={(v) => set({ due: v })} label="마감일 고르기">
              <span className={`rounded-sm px-(--space-12) py-[6px] text-[15px] font-medium ${draft.due ? 'bg-accent-soft text-accent' : 'bg-surface text-text-muted'}`}>
                {draft.due ? formatLongDate(draft.due) : '없음'}
              </span>
            </DatePick>
          </div>
          <div className="mx-(--space-16) h-px bg-border" />
          <div className="flex min-h-[60px] items-center gap-(--space-12) px-(--space-16)">
            <Pin size={20} strokeWidth={1.8} aria-hidden />
            <span className="flex-1 text-[15px]">상단 고정</span>
            <Toggle on={draft.pinned} onChange={(v) => set({ pinned: v })} label="상단 고정" />
          </div>
        </div>

        {draft.cands && (
          <section className="flex flex-col gap-(--space-12) rounded-md bg-surface-sunken p-(--space-16)">
            <div className="flex items-center gap-(--space-8)">
              <SquareCheck size={18} strokeWidth={1.8} aria-hidden className="text-accent" />
              <h2 className="flex-1 text-[15px] font-bold">후보</h2>
              <button
                type="button"
                aria-label="후보 없애기"
                className="-m-2 p-2 text-text-muted"
                onClick={() => {
                  if (filled(draft.cands!.rows, draft.cands!.kind).length > 0 && !confirm('입력한 후보를 모두 지울까요?')) return;
                  set({ cands: null });
                }}
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex gap-(--space-8)">
              <Chip active={draft.cands.kind === 'text'} onClick={() => changeKind('text')}>텍스트</Chip>
              <Chip active={draft.cands.kind === 'date'} onClick={() => changeKind('date')}>날짜</Chip>
            </div>
            {draft.cands.rows.map((r, idx) => (
              <div key={r.id} className="flex flex-col gap-(--space-8) rounded-md border border-border bg-surface p-(--space-12)">
                <div className="flex items-center gap-(--space-12)">
                  <span aria-hidden className="size-[22px] shrink-0 rounded-[7px] border-2 border-border" />
                  {draft.cands!.kind === 'text' ? (
                    <input
                      value={r.label}
                      onChange={(e) => setRow(r.id, { label: e.target.value })}
                      placeholder={`후보 ${idx + 1}`}
                      aria-label={`후보 ${idx + 1}`}
                      className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-text-muted"
                    />
                  ) : (
                    <DatePick value={r.dateValue} onChange={(v) => setRow(r.id, { dateValue: v })} label={`후보 ${idx + 1} 날짜`}>
                      <span className={`text-[16px] ${r.dateValue ? '' : 'text-text-muted'}`}>{r.dateValue ? formatLongDate(r.dateValue) : '날짜 고르기'}</span>
                    </DatePick>
                  )}
                  <span className="flex-1" />
                  <button
                    type="button"
                    aria-label="이 후보 지우기"
                    className="-m-2 p-2 text-text"
                    onClick={() => setDraft((d) => (d.cands ? { ...d, cands: { ...d.cands, rows: d.cands.rows.filter((x) => x.id !== r.id) } } : d))}
                  >
                    <X size={18} />
                  </button>
                </div>
                {r.extra ? (
                  <div className="flex flex-col gap-(--space-4) pl-[34px]">
                    <label className="flex items-center gap-(--space-8) text-[14px]">
                      <Link2 size={15} aria-hidden className="text-accent" />
                      <input
                        value={r.linkUrl}
                        onChange={(e) => setRow(r.id, { linkUrl: e.target.value })}
                        placeholder="링크"
                        inputMode="url"
                        aria-label="링크"
                        className="min-w-0 flex-1 bg-transparent text-accent underline outline-none placeholder:text-text-muted placeholder:no-underline"
                      />
                    </label>
                    {r.linkUrl.trim() && !isHttpUrl(r.linkUrl.trim()) && <p className="text-[12px] text-danger">http:// 또는 https://로 시작해야 해요</p>}
                    {r.linkUrl.trim() && isHttpUrl(r.linkUrl.trim()) && <p className="text-[12px] text-text-muted">{shortenUrl(r.linkUrl)}</p>}
                    <label className="flex items-center gap-(--space-8) text-[14px] text-text-muted">
                      <Pencil size={15} aria-hidden />
                      <input
                        value={r.note}
                        onChange={(e) => setRow(r.id, { note: e.target.value })}
                        placeholder="메모"
                        aria-label="메모"
                        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-muted"
                      />
                    </label>
                  </div>
                ) : (
                  <button type="button" onClick={() => setRow(r.id, { extra: true })} className="flex items-center gap-(--space-4) self-start pl-[34px] text-[13px] text-text-muted">
                    <Plus size={14} aria-hidden /> 링크·메모 추가
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setDraft((d) => (d.cands ? { ...d, cands: { ...d.cands, rows: [...d.cands.rows, blankRow()] } } : d))}
              className="flex min-h-11 items-center gap-(--space-8) self-start text-[14px] font-medium text-accent"
            >
              <Plus size={18} aria-hidden /> 후보 추가
            </button>
            {!candsOk && <p className="text-[12px] text-danger">후보는 2개 이상 있어야 해요</p>}
          </section>
        )}
        {id && (
          <button
            type="button"
            onClick={() => {
              const cur = item ?? detail.data?.item;
              if (!cur || !confirm('이 할 일을 삭제할까요?')) return;
              void deleteItem(cur);
              clearDraft(key);
              // 상세 화면을 거쳐 왔어도 지운 할 일로 돌아가지 않게 목록으로 간다.
              go('/', { replace: true });
            }}
            className="mt-(--space-8) flex min-h-12 items-center justify-center gap-(--space-8) rounded-md bg-surface text-[15px] font-medium text-danger"
          >
            <Trash2 size={18} aria-hidden /> 할 일 삭제
          </button>
        )}
      </div>
    </div>
  );
}

function AddPill({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-8 items-center gap-(--space-4) rounded-full border border-accent px-(--space-12) py-[5px] text-[13px] font-medium text-accent">
      <Plus size={14} strokeWidth={2.5} aria-hidden />
      {children}
    </button>
  );
}

