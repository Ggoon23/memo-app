// 장보기 상세(C2)와 새 장보기(C3). 계획서 8.2절.
import { addDays, formatLongDate, parseShoppingInput, relativeDayLabel, thisWeekend, todayKST } from '@memo/shared';
import type { SyncItem, SyncShoppingList } from '@memo/shared';
import { Calendar } from 'lucide-react';
import { useState } from 'react';
import { ListRow } from '../components/cards.tsx';
import {
  ActionSheet, AuthorDot, BackBar, BottomSheet, Chip, DatePick, EditBar, EmptyState, QuickAdd, RowGroup, SectionLabel,
} from '../components/ui.tsx';
import { addShoppingItem, createList, deleteItem, deleteList, editItem, editList, moveAndFinish, setDone } from '../lib/actions.ts';
import { putRows, useData, myId } from '../lib/data.ts';
import { clearDraft, useDraft } from '../lib/draft.ts';
import { go, goBack } from '../lib/nav.ts';
import { usePastLists } from '../lib/queries.ts';
import { toast } from '../lib/toast.ts';

// ── 장보는 날 고르기(C3의 칩) ──

type DateMode = 'today' | 'tomorrow' | 'weekend' | 'pick' | 'none';

function dateFor(mode: DateMode, picked: string | null, today: string): string | null {
  if (mode === 'today') return today;
  if (mode === 'tomorrow') return addDays(today, 1);
  if (mode === 'weekend') return thisWeekend(today);
  if (mode === 'pick') return picked;
  return null;
}

function modeOf(date: string | null, today: string): DateMode {
  if (!date) return 'none';
  if (date === today) return 'today';
  if (date === addDays(today, 1)) return 'tomorrow';
  if (date === thisWeekend(today)) return 'weekend';
  return 'pick';
}

function ShopDateChoice({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const today = todayKST();
  const mode = modeOf(value, today);
  const chips: { key: DateMode; label: string }[] = [
    { key: 'today', label: '오늘' },
    { key: 'tomorrow', label: '내일' },
    { key: 'weekend', label: '이번 주말' },
  ];
  return (
    <div className="flex flex-col gap-(--space-12)">
      <div className="flex flex-wrap gap-(--space-8)">
        {chips.map((c) => (
          <Chip key={c.key} active={mode === c.key} onClick={() => onChange(dateFor(c.key, null, today))}>
            {c.label}
          </Chip>
        ))}
        <DatePick value={value} onChange={onChange} label="날짜 선택">
          <span
            className={`flex min-h-8 items-center rounded-full px-[14px] py-[6px] text-[14px] leading-[1.4] ${
              mode === 'pick' ? 'bg-text font-bold text-surface' : 'bg-surface-sunken font-medium text-text-muted'
            }`}
          >
            날짜 선택
          </span>
        </DatePick>
        <Chip active={mode === 'none'} onClick={() => onChange(null)}>
          정하지 않음
        </Chip>
      </div>
      <p className="text-[13px] text-accent">{value ? `${formatLongDate(value)}로 정했어요` : '날짜는 나중에 정해도 돼요'}</p>
    </div>
  );
}

// ── 새 장보기(C3) ──

interface ListDraft {
  title: string;
  date: string | null;
  items: string[];
}

export function NewShoppingScreen() {
  const [draft, setDraft] = useDraft<ListDraft>('list:new', () => ({ title: '', date: null, items: [] }));
  const [saving, setSaving] = useState(false);
  const leave = () => {
    clearDraft('list:new');
    goBack('/');
  };
  const save = async () => {
    if (!draft.title.trim()) return toast('어떤 장보기인지 적어 주세요');
    setSaving(true);
    const id = await createList({ title: draft.title, shopDate: draft.date, items: draft.items });
    setSaving(false);
    if (!id) return;
    clearDraft('list:new');
    go(`/shopping/${id}`, { replace: true });
  };
  const me = myId();
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <EditBar title="새 장보기" onCancel={leave} onSave={() => void save()} saveDisabled={saving || !draft.title.trim()} />
      <div className="flex flex-col gap-(--space-16) px-(--space-20) pb-(--space-24)">
        <label className="flex flex-col gap-(--space-8)">
          <span className="text-[13px] font-bold text-text-muted">어떤 장보기?</span>
          <input
            autoFocus
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            placeholder="예: 이마트 주말 장보기"
            className="border-b-2 border-accent bg-transparent pb-(--space-12) text-[22px] font-bold outline-none placeholder:font-medium placeholder:text-text-muted"
          />
        </label>
        <div className="flex flex-col gap-(--space-12)">
          <span className="text-[13px] font-bold text-text-muted">언제 장보러 가요?</span>
          <ShopDateChoice value={draft.date} onChange={(v) => setDraft((d) => ({ ...d, date: v }))} />
        </div>
        <div className="flex flex-col gap-(--space-12)">
          <span className="text-[13px] font-bold text-text-muted">살 것</span>
          <QuickAdd placeholder="살 것 추가 (엔터로 바로 추가)" onAdd={(t) => setDraft((d) => ({ ...d, items: [...d.items, t] }))} />
          {draft.items.length > 0 && (
            <ul className="flex flex-col">
              {draft.items.map((t, i) => {
                const p = parseShoppingInput(t);
                return (
                  <li key={i} className="flex min-h-12 items-center gap-(--space-12) border-b border-border px-(--space-16) last:border-b-0">
                    <span aria-hidden className="size-[22px] shrink-0 rounded-[7px] border-2 border-border" />
                    <span className="flex-1 text-[15px]">{p.title}</span>
                    <span className="text-[13px] font-medium text-text-muted">×{p.quantity}</span>
                    <AuthorDot userId={me} />
                    <button
                      type="button"
                      aria-label={`${p.title} 빼기`}
                      className="-mr-2 p-2 text-[13px] text-text-muted"
                      onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }))}
                    >
                      빼기
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[12px] text-text-muted">수량은 "우유 2"나 "우유2"처럼 뒤에 숫자를 붙이면 자동으로 들어가요</p>
        </div>
      </div>
    </div>
  );
}

// ── 장보기 상세(C2) ──

export function ShoppingDetailScreen({ id }: { id: string }) {
  const data = useData();
  const localList = data.shoppingLists[id];
  // 끝난 묶음은 동기화 목록에 없다. 지난 장보기 목록에서 찾는다.
  const past = usePastLists(!localList);
  const pastPage = past.data?.pages.find((p) => p.rows.some((r) => r.id === id));
  const list = localList ?? pastPage?.rows.find((r) => r.id === id);
  const items = (localList ? Object.values(data.items) : pastPage?.items ?? [])
    .filter((i) => i.type === 'shopping' && i.listId === id)
    .sort((a, b) => a.createdAt - b.createdAt);
  // 지난 장보기를 다시 열면 살 것도 함께 목록 캐시에 넣는다(묶음만 넣으면 살 것이 빈 것처럼 보인다).
  const reopen = () => {
    if (!list) return;
    if (!localList && pastPage) putRows('items', pastPage.items.filter((i) => i.listId === id));
    void editList(list, { finished: false });
  };
  const [menu, setMenu] = useState(false);
  const [editTitle, setEditTitle] = useState<string | null>(null);
  const [dateSheet, setDateSheet] = useState(false);
  const [editing, setEditing] = useState<SyncItem | null>(null);
  const [finishSheet, setFinishSheet] = useState(false);

  if (!list) {
    return (
      <div className="flex min-h-full flex-col">
        <BackBar onBack={() => goBack('/')} />
        <div className="p-(--space-16)">
          {past.isPending ? <p className="text-text-muted">불러오는 중…</p> : <EmptyState title="삭제된 장보기예요" hint="휴지통에서 복원할 수 있어요" />}
        </div>
      </div>
    );
  }

  const finished = list.finishedAt != null;
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const today = todayKST();
  const rel = list.shopDate ? relativeDayLabel(list.shopDate, today) : null;

  const finish = () => {
    if (open.length > 0) return setFinishSheet(true);
    void editList(list, { finished: true });
    goBack('/');
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar onBack={() => goBack('/')} onMenu={() => setMenu(true)} />
      <div className="flex flex-1 flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        <div className="flex flex-col gap-(--space-8) px-(--space-4)">
          {editTitle != null ? (
            <input
              autoFocus
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={() => {
                if (editTitle.trim() && editTitle.trim() !== list.title) void editList(list, { title: editTitle.trim() });
                setEditTitle(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              aria-label="제목"
              className="border-b-2 border-accent bg-transparent text-[24px] font-bold outline-none"
            />
          ) : (
            <button type="button" disabled={finished} onClick={() => setEditTitle(list.title)} className="text-left text-[24px] font-bold leading-[1.4]">
              {list.title}
            </button>
          )}
          <button
            type="button"
            disabled={finished}
            onClick={() => setDateSheet(true)}
            className={`flex items-center gap-[6px] self-start rounded-full px-(--space-12) py-(--space-4) text-[13px] font-bold ${
              rel === '지남' && !finished ? 'bg-warn-bg text-danger' : 'bg-accent-soft text-accent'
            }`}
          >
            <Calendar size={15} aria-hidden />
            {list.shopDate ? `${formatLongDate(list.shopDate)}${finished ? '' : ` · ${rel}`}` : '날짜 미정'}
            {finished && ' · 끝남'}
          </button>
          <div className="flex items-center gap-(--space-8)">
            <div className="relative h-1.5 flex-1 overflow-hidden rounded-[3px] bg-surface-sunken">
              <div className="absolute inset-y-0 left-0 rounded-[3px] bg-accent" style={{ width: `${items.length ? (done.length / items.length) * 100 : 0}%` }} />
            </div>
            <span className="text-[12px] font-medium text-text-muted">{done.length}/{items.length} 담음</span>
          </div>
        </div>
        {!finished && <QuickAdd placeholder="살 것 추가 (엔터로 바로 추가)" onAdd={(t) => void addShoppingItem(id, t)} />}
        <SectionLabel>살 것 {open.length}</SectionLabel>
        {open.length > 0 ? (
          <RowGroup>
            {open.map((i) => (
              <ListRow key={i.id} title={i.title} done={false} quantity={i.quantity} authorId={i.createdBy} onToggle={() => void setDone(i, true)} onLongPress={finished ? undefined : () => setEditing(i)} />
            ))}
          </RowGroup>
        ) : (
          <p className="text-[13px] text-text-muted">{items.length ? '다 담았어요' : '살 것을 추가해 보세요. "우유 2"처럼 쓰면 수량이 들어가요'}</p>
        )}
        {done.length > 0 && (
          <>
            <SectionLabel>담음 {done.length}</SectionLabel>
            <RowGroup>
              {done.map((i) => (
                <ListRow key={i.id} title={i.title} done quantity={i.quantity} authorId={i.createdBy} onToggle={() => void setDone(i, false)} onLongPress={finished ? undefined : () => setEditing(i)} />
              ))}
            </RowGroup>
          </>
        )}
        <div className="flex-1" />
        {!finished ? (
          <button type="button" onClick={finish} className="mt-(--space-16) min-h-[52px] rounded-md bg-surface-sunken text-[16px] font-bold">
            장보기 끝
          </button>
        ) : (
          <button type="button" onClick={reopen} className="mt-(--space-16) min-h-[52px] rounded-md bg-surface-sunken text-[16px] font-bold">
            다시 열기
          </button>
        )}
      </div>

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        actions={[
          ...(!finished ? [{ label: '제목 고치기', run: () => setEditTitle(list.title) }, { label: '장보는 날 바꾸기', run: () => setDateSheet(true) }] : []),
          ...(finished ? [{ label: '다시 열기', run: reopen }] : []),
          {
            label: '삭제', danger: true, run: () => {
              if (!confirm('이 장보기와 살 것을 모두 삭제할까요? 30일 동안 휴지통에 있어요.')) return;
              void deleteList(list);
              goBack('/');
            },
          },
        ]}
      />
      <BottomSheet open={dateSheet} onClose={() => setDateSheet(false)} title="언제 장보러 가요?">
        <ShopDateChoice
          value={list.shopDate}
          onChange={(v) => {
            void editList(list, { shopDate: v });
            setDateSheet(false);
          }}
        />
      </BottomSheet>
      <ShoppingItemSheet item={editing} onClose={() => setEditing(null)} />
      <FinishSheet open={finishSheet} list={list} remaining={open.length} onClose={() => setFinishSheet(false)} />
    </div>
  );
}

function ShoppingItemSheet({ item, onClose }: { item: SyncItem | null; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [qty, setQty] = useState(1);
  const [forId, setForId] = useState<string | null>(null);
  if (item && forId !== item.id) {
    setForId(item.id);
    setTitle(item.title);
    setQty(item.quantity);
  }
  if (!item) return null;
  return (
    <BottomSheet open onClose={onClose} title="살 것 고치기">
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="이름" className="min-h-11 rounded-sm bg-surface-sunken px-(--space-12) text-[15px] outline-none" />
      <div className="flex items-center gap-(--space-12)">
        <span className="flex-1 text-[15px]">수량</span>
        <button type="button" aria-label="하나 빼기" onClick={() => setQty((q) => Math.max(1, q - 1))} className="size-11 rounded-sm bg-surface-sunken text-[20px]">−</button>
        <span className="w-8 text-center text-[16px] font-bold">{qty}</span>
        <button type="button" aria-label="하나 더" onClick={() => setQty((q) => Math.min(99, q + 1))} className="size-11 rounded-sm bg-surface-sunken text-[20px]">+</button>
      </div>
      <div className="flex items-center justify-between pt-(--space-8)">
        <button
          type="button"
          className="min-h-11 text-[15px] text-danger"
          onClick={() => {
            void deleteItem(item);
            onClose();
          }}
        >
          삭제
        </button>
        <button
          type="button"
          className="min-h-11 rounded-md bg-accent px-(--space-20) text-[15px] font-bold text-on-accent"
          onClick={() => {
            if (title.trim()) void editItem(item, { title: title.trim(), quantity: qty });
            onClose();
          }}
        >
          저장
        </button>
      </div>
    </BottomSheet>
  );
}

/** "장보기 끝": 남은 살 것이 있으면 옮길지 묻는다(계획서 8.2절). */
function FinishSheet({ open, list, remaining, onClose }: { open: boolean; list: SyncShoppingList; remaining: number; onClose: () => void }) {
  const data = useData();
  const others = Object.values(data.shoppingLists).filter((l) => l.id !== list.id && l.finishedAt == null);
  const [newTitle, setNewTitle] = useState<string | null>(null);
  const done = () => {
    onClose();
    goBack('/');
  };
  return (
    <BottomSheet open={open} onClose={onClose} title={`안 담은 살 것이 ${remaining}개 있어요`}>
      <p className="text-[14px] text-text-muted">다른 장보기로 옮기거나 그대로 두고 끝낼 수 있어요.</p>
      {others.map((l) => (
        <button
          key={l.id}
          type="button"
          className="min-h-12 border-b border-border text-left text-[16px]"
          onClick={() => {
            void moveAndFinish(list, { listId: l.id });
            done();
          }}
        >
          「{l.title}」로 옮기고 끝내기
        </button>
      ))}
      {newTitle == null ? (
        <button type="button" className="min-h-12 border-b border-border text-left text-[16px]" onClick={() => setNewTitle('')}>
          새 장보기로 옮기고 끝내기
        </button>
      ) : (
        <form
          className="flex gap-(--space-8) border-b border-border py-(--space-8)"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTitle.trim()) return;
            void moveAndFinish(list, { title: newTitle, shopDate: null });
            done();
          }}
        >
          <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="새 장보기 이름" className="min-h-11 flex-1 rounded-sm bg-surface-sunken px-(--space-12) outline-none" />
          <button type="submit" className="min-h-11 px-(--space-12) font-bold text-accent">옮기기</button>
        </form>
      )}
      <button
        type="button"
        className="min-h-12 text-left text-[16px] text-text-muted"
        onClick={() => {
          void editList(list, { finished: true });
          done();
        }}
      >
        그대로 두고 끝내기
      </button>
    </BottomSheet>
  );
}
