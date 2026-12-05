// 화면에 보이는 순서와 문구를 정하는 순수 함수(계획서 8.1~8.5절). 화면은 이 결과를 그리기만 한다.
import type { SyncGifticon, SyncItem, SyncShoppingList } from './types.ts';
import { addDays, dday, diffDays, formatShortDate, isArchived, kstDate, relativeDayLabel, weekdayIndex } from './time.ts';

// ── 할 일 ──

/** 마감일 가까운 순, 마감일 없는 것은 뒤에 만든 순서로(계획서 8.1절). */
function byDueThenCreated(a: SyncItem, b: SyncItem): number {
  if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate) || a.createdAt - b.createdAt;
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;
  return a.createdAt - b.createdAt;
}

export interface TodoSections {
  pinned: SyncItem[];
  open: SyncItem[];
  done: SyncItem[];
}

/** 구역: 고정됨, 할 일, 완료. 완료는 완료한 시각 최신순. 7일 지난 완료는 보관함으로 빠진다. */
export function todoSections(items: SyncItem[], now: number): TodoSections {
  const todos = items.filter((i) => i.type === 'todo' && !isArchived(i.doneAt, now));
  return {
    pinned: todos.filter((i) => !i.done && i.pinned).sort(byDueThenCreated),
    open: todos.filter((i) => !i.done && !i.pinned).sort(byDueThenCreated),
    done: todos.filter((i) => i.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
  };
}

/** '12/5 (토) 마감'. 지났으면 overdue. 완료한 할 일은 지남 표시를 하지 않는다. */
export function dueLabel(item: Pick<SyncItem, 'dueDate' | 'done'>, today: string): { text: string; overdue: boolean } | null {
  if (!item.dueDate) return null;
  return { text: `${formatShortDate(item.dueDate)} 마감`, overdue: !item.done && dday(item.dueDate, today) < 0 };
}

/** 설명이나 후보가 있는 할 일만 붙는 표시: '설명 · 후보 3'. 확정되면 '확정: 가평'. */
export function todoHint(item: Pick<SyncItem, 'hasBody' | 'candidateCount' | 'chosenLabel'>): string | null {
  if (item.chosenLabel) return `확정: ${item.chosenLabel}`;
  const parts: string[] = [];
  if (item.hasBody) parts.push('설명');
  if (item.candidateCount > 0) parts.push(`후보 ${item.candidateCount}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** 상세 화면이 열리는 할 일인지(설명이나 후보가 있을 때만). */
export const hasTodoDetail = (item: Pick<SyncItem, 'hasBody' | 'candidateCount'>): boolean => item.hasBody || item.candidateCount > 0;

const NTH = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째'];

/** 월요일 시작 주를 '11월 다섯째 주'로. 달은 그 주의 일요일이 속한 달, 그 달 1일이 든 주가 첫째 주. */
export function weekOfMonthLabel(weekStart: string): string {
  const end = addDays(weekStart, 6);
  const [, m, d] = end.split('-').map(Number) as [number, number, number];
  const first = addDays(end, -(d - 1));
  const firstWeekStart = addDays(first, -((weekdayIndex(first) + 6) % 7));
  const n = Math.round(diffDays(weekStart, firstWeekStart) / 7);
  return `${m}월 ${NTH[n] ?? `${n + 1}번째`} 주`;
}

/** 완료 보관함: 완료한 주(월요일 시작, 한국 날짜)로 묶는다. 최신순. */
export function groupByDoneWeek(items: SyncItem[]): { weekStart: string; label: string; items: SyncItem[] }[] {
  const groups = new Map<string, SyncItem[]>();
  for (const it of items) {
    if (it.doneAt == null) continue;
    const date = kstDate(it.doneAt);
    const start = addDays(date, -((weekdayIndex(date) + 6) % 7));
    groups.set(start, [...(groups.get(start) ?? []), it]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([weekStart, list]) => {
      return {
        weekStart,
        label: weekOfMonthLabel(weekStart),
        items: list.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
      };
    });
}

// ── 장보기 ──

export interface ListSummary {
  list: SyncShoppingList;
  items: SyncItem[];
  total: number;
  done: number;
  /** '우유 ×2 · 계란 30구 · 대파 외 2개' */
  preview: string;
  /** '12/5 (토) · 내일', '12/9 (수) · D-3', '날짜 미정', '12/1 (화) · 지남', '11/29 (일) · 끝남' */
  dateLabel: string;
  overdue: boolean;
}

export function summarizeList(list: SyncShoppingList, all: SyncItem[], today: string): ListSummary {
  const items = all.filter((i) => i.type === 'shopping' && i.listId === list.id).sort((a, b) => a.createdAt - b.createdAt);
  const open = items.filter((i) => !i.done);
  const shown = (open.length > 0 ? open : items).slice(0, 3).map((i) => (i.quantity > 1 ? `${i.title} ×${i.quantity}` : i.title));
  const rest = (open.length > 0 ? open.length : items.length) - shown.length;
  let dateLabel = '날짜 미정';
  let overdue = false;
  if (list.finishedAt != null) {
    dateLabel = list.shopDate ? `${formatShortDate(list.shopDate)} · 끝남` : '끝남';
  } else if (list.shopDate) {
    const rel = relativeDayLabel(list.shopDate, today);
    overdue = rel === '지남';
    dateLabel = `${formatShortDate(list.shopDate)} · ${rel}`;
  }
  return {
    list, items, total: items.length, done: items.length - open.length,
    preview: shown.length === 0 ? '' : rest > 0 ? `${shown.join(' · ')} 외 ${rest}개` : shown.join(' · '),
    dateLabel, overdue,
  };
}

/** 다가오는 장보기: 지났는데 끝나지 않은 것 맨 위, 그다음 장보는 날 가까운 순, 날짜 없는 것은 뒤. */
export function upcomingLists(lists: SyncShoppingList[], items: SyncItem[], today: string): ListSummary[] {
  return lists
    .filter((l) => l.finishedAt == null)
    .map((l) => summarizeList(l, items, today))
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      const da = a.list.shopDate;
      const db = b.list.shopDate;
      if (da && db) return da.localeCompare(db) || a.list.createdAt - b.list.createdAt;
      if (da) return -1;
      if (db) return 1;
      return a.list.createdAt - b.list.createdAt;
    });
}

// ── 기프티콘 ──

export interface GifticonSections {
  soon: SyncGifticon[];
  later: SyncGifticon[];
  expired: SyncGifticon[];
}

/** 사용 가능: 7일 이내 만료(강조), 그 외, 만료됨(맨 아래). 각 구역은 유효기간 가까운 순(계획서 8.4절). */
export function gifticonSections(list: SyncGifticon[], today: string): GifticonSections {
  const usable = list.filter((g) => g.usedAt == null).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.createdAt - b.createdAt);
  return {
    soon: usable.filter((g) => { const n = diffDays(g.expiresOn, today); return n >= 0 && n <= 7; }),
    later: usable.filter((g) => diffDays(g.expiresOn, today) > 7),
    expired: usable.filter((g) => diffDays(g.expiresOn, today) < 0).reverse(),
  };
}

/** 'D-3', '오늘까지', '만료됨' */
export function gifticonDday(expiresOn: string, today: string): string {
  const n = diffDays(expiresOn, today);
  if (n === 0) return '오늘까지';
  if (n < 0) return '만료됨';
  return `D-${n}`;
}

/** 바코드 번호를 4자리씩 띄운다(크게 보기, 계획서 8.4절). */
export function groupDigits(value: string): string {
  return value.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}
