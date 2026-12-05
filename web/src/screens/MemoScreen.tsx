// 메모 탭(Figma B1 할 일, C1 장보기, D0 메모, 시안 없는 "전체"). 위쪽 칩으로 바꾸고 좌우로 밀어도 바뀐다(계획서 7.1절).
import {
  dueLabel, hasTodoDetail, summarizeList, todayKST, todoHint, todoSections, upcomingLists,
} from '@memo/shared';
import type { SyncItem } from '@memo/shared';
import { Archive, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import { MemoCard, ShoppingListCard, ListRow } from '../components/cards.tsx';
import { Chip, EmptyState, IconButton, PageHeader, QuickAdd, RowGroup, SectionLabel } from '../components/ui.tsx';
import { createTodo, setDone } from '../lib/actions.ts';
import { useData } from '../lib/data.ts';
import { ago } from '../lib/format.ts';
import { useNow } from '../lib/format.ts';
import { go, memoChip, useMemoChip } from '../lib/nav.ts';
import type { MemoChip } from '../lib/nav.ts';
import { usePastLists } from '../lib/queries.ts';
import { usePeople } from '../lib/users.ts';

const CHIPS: { key: MemoChip; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'todo', label: '할 일' },
  { key: 'shopping', label: '장보기' },
  { key: 'note', label: '메모' },
];

/** 지금 오른쪽 칸(폴드 2단)에 열린 항목 id. 목록에서 강조한다. */
function useOpenId(): string | null {
  const [loc] = useLocation();
  const m = /^\/(?:todo|shopping|memo)\/([^/]+)/.exec(loc);
  return m && m[1] !== 'archive' ? m[1]! : null;
}

function matches(q: string, ...texts: (string | null | undefined)[]): boolean {
  if (!q) return true;
  const n = q.toLowerCase();
  return texts.some((t) => t?.toLowerCase().includes(n));
}

export function MemoScreen() {
  const chip = useMemoChip();
  const [query, setQuery] = useState<string | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  // 좌우로 밀어 칩 바꾸기. 세로 스크롤과 섞이지 않게 가로 이동이 충분히 클 때만.
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]!;
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const i = CHIPS.findIndex((c) => c.key === chip);
    const next = CHIPS[i + (dx < 0 ? 1 : -1)];
    if (next) memoChip.set(next.key);
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <PageHeader
        title="메모"
        right={
          <IconButton label={query == null ? '검색' : '검색 닫기'} onClick={() => setQuery(query == null ? '' : null)}>
            {query == null ? <Search size={24} strokeWidth={1.8} /> : <X size={24} strokeWidth={1.8} />}
          </IconButton>
        }
      />
      {query != null && (
        <div className="px-(--space-16) pb-(--space-8)">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="제목이나 내용으로 찾기"
            aria-label="찾기"
            className="w-full rounded-md bg-surface-sunken px-(--space-16) py-(--space-12) text-[15px] outline-none placeholder:text-text-muted"
          />
        </div>
      )}
      <nav aria-label="종류" className="flex gap-(--space-8) overflow-x-auto px-(--space-20) py-(--space-8)">
        {CHIPS.map((c) => (
          <Chip key={c.key} active={chip === c.key} onClick={() => memoChip.set(c.key)}>
            {c.label}
          </Chip>
        ))}
      </nav>
      <div className="flex flex-1 flex-col gap-(--space-12) px-(--space-16) pt-(--space-8) pb-(--space-24)">
        {chip === 'all' && <AllView q={query ?? ''} />}
        {chip === 'todo' && <TodoView q={query ?? ''} />}
        {chip === 'shopping' && <ShoppingView q={query ?? ''} />}
        {chip === 'note' && <NoteView q={query ?? ''} />}
      </div>
    </div>
  );
}

// ── 할 일(B1) ──

export function TodoRow({ item, today }: { item: SyncItem; today: string }) {
  const openId = useOpenId();
  const due = dueLabel(item, today);
  const detail = hasTodoDetail(item);
  return (
    <ListRow
      title={item.title}
      done={item.done}
      onToggle={() => void setDone(item, !item.done)}
      sub={due?.text}
      subDanger={due?.overdue}
      hint={todoHint(item)}
      authorId={item.createdBy}
      onOpen={detail ? () => go(`/todo/${item.id}`) : undefined}
      onLongPress={() => go(`/todo/${item.id}/edit`)}
      selected={openId === item.id}
    />
  );
}

function Section({ label, children, onLabel }: { label: string; children: ReactNode; onLabel?: () => void }) {
  return (
    <>
      {onLabel ? (
        <button type="button" onClick={onLabel} className="self-start text-left">
          <SectionLabel>{label} ›</SectionLabel>
        </button>
      ) : (
        <SectionLabel>{label}</SectionLabel>
      )}
      {children}
    </>
  );
}

function TodoView({ q }: { q: string }) {
  const data = useData();
  const now = useNow();
  const today = todayKST(now);
  const s = useMemo(() => todoSections(Object.values(data.items), now), [data.items, now]);
  const f = (list: SyncItem[]) => list.filter((i) => matches(q, i.title, i.chosenLabel));
  const pinned = f(s.pinned);
  const open = f(s.open);
  const done = f(s.done);
  const archived = data.counts.archivedTodos;
  return (
    <>
      {!q && (
        <QuickAdd
          placeholder="할 일 추가 (엔터로 바로 추가)"
          onAdd={(title) => void createTodo({ title })}
        />
      )}
      {pinned.length > 0 && (
        <Section label="고정됨">
          <RowGroup>{pinned.map((i) => <TodoRow key={i.id} item={i} today={today} />)}</RowGroup>
        </Section>
      )}
      <Section label={`할 일 ${open.length}`}>
        {open.length > 0 ? (
          <RowGroup>{open.map((i) => <TodoRow key={i.id} item={i} today={today} />)}</RowGroup>
        ) : (
          <EmptyState title={q ? '찾는 할 일이 없어요' : '할 일이 없어요'} hint={q ? undefined : '위 입력창에 쓰고 엔터를 누르면 바로 추가돼요'} />
        )}
      </Section>
      {done.length > 0 && (
        <Section label={`완료 ${done.length}`}>
          <RowGroup>{done.map((i) => <TodoRow key={i.id} item={i} today={today} />)}</RowGroup>
        </Section>
      )}
      {!q && (
        <>
          <button
            type="button"
            onClick={() => go('/todo/archive')}
            className="flex min-h-11 items-center justify-center gap-[6px] rounded-[10px] border border-border py-[10px] text-[14px] font-medium text-text-muted"
          >
            <Archive size={16} strokeWidth={1.8} aria-hidden />
            완료 보관함 ({archived})
          </button>
          <p className="text-[12px] text-text-muted">완료하고 7일이 지나면 보관함으로 옮겨져요</p>
        </>
      )}
    </>
  );
}

// ── 장보기(C1) ──

function ShoppingView({ q }: { q: string }) {
  const data = useData();
  const now = useNow();
  const today = todayKST(now);
  const items = Object.values(data.items);
  const upcoming = upcomingLists(Object.values(data.shoppingLists), items, today).filter(
    (s) => matches(q, s.list.title) || s.items.some((i) => matches(q, i.title)),
  );
  const [showPast, setShowPast] = useState(false);
  const past = usePastLists(showPast);
  const pastRows = past.data?.pages.flatMap((p) => p.rows.map((l) => summarizeList(l, p.items, today))) ?? [];
  return (
    <>
      <Section label={`다가오는 장보기 ${upcoming.length}`}>
        {upcoming.length > 0 ? (
          upcoming.map((s) => (
            <ShoppingListCard
              key={s.list.id}
              title={s.list.title}
              dateLabel={s.dateLabel}
              preview={s.preview}
              done={s.done}
              total={s.total}
              overdue={s.overdue}
              onOpen={() => go(`/shopping/${s.list.id}`)}
            />
          ))
        ) : (
          <EmptyState title="다가오는 장보기가 없어요" hint="아래 + 버튼으로 새 장보기를 만들 수 있어요" />
        )}
      </Section>
      <SectionLabel>지난 장보기</SectionLabel>
      {!showPast ? (
        <button type="button" onClick={() => setShowPast(true)} className="min-h-11 rounded-[10px] border border-border text-[14px] font-medium text-text-muted">
          지난 장보기 보기
        </button>
      ) : (
        <>
          {past.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
          {past.isError && <p className="text-[13px] text-danger">불러오지 못했어요</p>}
          {pastRows.filter((s) => matches(q, s.list.title)).map((s) => (
            <ShoppingListCard
              key={s.list.id}
              past
              title={s.list.title}
              dateLabel={s.dateLabel}
              preview={s.preview}
              done={s.done}
              total={s.total}
              onOpen={() => go(`/shopping/${s.list.id}`)}
            />
          ))}
          {past.data && pastRows.length === 0 && <p className="text-[13px] text-text-muted">지난 장보기가 없어요</p>}
          {past.hasNextPage && (
            <button type="button" onClick={() => void past.fetchNextPage()} disabled={past.isFetchingNextPage} className="min-h-11 text-[14px] font-medium text-accent">
              더 보기
            </button>
          )}
        </>
      )}
    </>
  );
}

// ── 메모(D0) ──

export function NoteCardFor({ item }: { item: SyncItem }) {
  const people = usePeople();
  const openId = useOpenId();
  return (
    <MemoCard
      title={item.title}
      preview={item.bodyPreview ?? ''}
      pinned={item.pinned}
      authorId={item.updatedBy}
      footer={`${people.name(item.updatedBy)} · ${ago(item.updatedAt)}${item.updatedAt - item.createdAt > 60_000 ? ' 수정' : ''}`}
      onOpen={() => go(`/memo/${item.id}`)}
      selected={openId === item.id}
    />
  );
}

function NoteView({ q }: { q: string }) {
  const data = useData();
  useNow();
  const notes = Object.values(data.items)
    .filter((i) => i.type === 'note' && matches(q, i.title, i.bodyPreview))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const pinned = notes.filter((n) => n.pinned);
  const rest = notes.filter((n) => !n.pinned);
  return (
    <>
      {pinned.length > 0 && <Section label="고정됨">{pinned.map((n) => <NoteCardFor key={n.id} item={n} />)}</Section>}
      <Section label={`메모 ${rest.length}`}>
        {rest.length > 0 ? rest.map((n) => <NoteCardFor key={n.id} item={n} />) : (
          <EmptyState title={q ? '찾는 메모가 없어요' : '메모가 없어요'} hint={q ? undefined : '아래 + 버튼으로 새 메모를 쓸 수 있어요'} />
        )}
      </Section>
    </>
  );
}

// ── 전체(시안 없음, 계획서 7.1절) ──

function AllView({ q }: { q: string }) {
  const data = useData();
  const now = useNow();
  const today = todayKST(now);
  const items = Object.values(data.items);
  const s = todoSections(items, now);
  const todos = [...s.pinned, ...s.open].filter((i) => matches(q, i.title));
  const lists = upcomingLists(Object.values(data.shoppingLists), items, today).filter((x) => matches(q, x.list.title));
  const notes = items
    .filter((i) => i.type === 'note' && matches(q, i.title, i.bodyPreview))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);
  const empty = todos.length + lists.length + notes.length === 0;
  return (
    <>
      {empty && <EmptyState title="아직 아무것도 없어요" hint="아래 + 버튼으로 할 일, 장보기, 메모를 추가해 보세요" />}
      {todos.length > 0 && (
        <Section label={`할 일 ${todos.length}`} onLabel={() => memoChip.set('todo')}>
          <RowGroup>{todos.map((i) => <TodoRow key={i.id} item={i} today={today} />)}</RowGroup>
        </Section>
      )}
      {lists.length > 0 && (
        <Section label={`장보기 ${lists.length}`} onLabel={() => memoChip.set('shopping')}>
          {lists.map((x) => (
            <ShoppingListCard
              key={x.list.id}
              title={x.list.title}
              dateLabel={x.dateLabel}
              preview={x.preview}
              done={x.done}
              total={x.total}
              overdue={x.overdue}
              onOpen={() => go(`/shopping/${x.list.id}`)}
            />
          ))}
        </Section>
      )}
      {notes.length > 0 && (
        <Section label="최근 메모" onLabel={() => memoChip.set('note')}>
          {notes.map((n) => <NoteCardFor key={n.id} item={n} />)}
        </Section>
      )}
    </>
  );
}

/** 오늘 완료한 것인지 등 날짜 비교에 쓰는 도우미(다른 화면에서도 씀) */
