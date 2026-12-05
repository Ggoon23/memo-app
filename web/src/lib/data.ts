// 목록 데이터와 동기화(계획서 6.3절, 5.2절 6~9번).
// 서버에서 목록을 받는 길은 syncNow 하나뿐이다. 화면은 캐시만 읽고, 변경은 캐시를 먼저 고친 뒤 서버에 보낸다.
import { QueryClient, useQuery } from '@tanstack/react-query';
import type {
  ItemType, MeResponse, MutationResult, SyncGifticon, SyncItem, SyncResponse, SyncShoppingList,
} from '@memo/shared';
import { api } from './api.ts';
import { loadLocal, saveLocal } from './local.ts';
import { toast } from './toast.ts';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      retry: false,
    },
  },
});

export interface AppData {
  cursor: number | null;
  items: Record<string, SyncItem>;
  shoppingLists: Record<string, SyncShoppingList>;
  gifticons: Record<string, SyncGifticon>;
  counts: SyncResponse['counts'];
}

const EMPTY: AppData = {
  cursor: null,
  items: {},
  shoppingLists: {},
  gifticons: {},
  counts: { archivedTodos: 0, usedGifticons: 0 },
};

const DATA_KEY = ['data'] as const;
const ME_KEY = ['me'] as const;

export const getData = (): AppData => queryClient.getQueryData<AppData>(DATA_KEY) ?? EMPTY;
export const getMe = (): MeResponse | undefined => queryClient.getQueryData<MeResponse>(ME_KEY);

function setData(next: AppData) {
  queryClient.setQueryData(DATA_KEY, next);
  void saveLocal('data', next);
}

export function useData(): AppData {
  return useQuery({ queryKey: DATA_KEY, queryFn: () => EMPTY, initialData: EMPTY }).data;
}

export function useMe(): MeResponse | undefined {
  return useQuery<MeResponse | undefined>({ queryKey: ME_KEY, queryFn: () => undefined, enabled: false }).data;
}

export function setMe(me: MeResponse) {
  queryClient.setQueryData(ME_KEY, me);
  void saveLocal('me', me);
}

/** 내 id. 로그인 뒤에만 부른다. */
export function myId(): string {
  const me = getMe();
  if (!me) throw new Error('로그인 정보가 없습니다');
  return me.me.id;
}

/** 기기에 저장해 둔 데이터를 먼저 올린다. 저장된 내 정보가 있으면 돌려준다. */
export async function restoreLocal(): Promise<MeResponse | undefined> {
  const [data, me] = await Promise.all([loadLocal<AppData>('data'), loadLocal<MeResponse>('me')]);
  if (data) queryClient.setQueryData(DATA_KEY, data);
  if (me) queryClient.setQueryData(ME_KEY, me);
  return me;
}

function byId<T extends { id: string }>(rows: T[]): Record<string, T> {
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}

function merge<T extends { id: string }>(prev: Record<string, T>, changed: T[], removed: string[]): Record<string, T> {
  if (changed.length === 0 && removed.length === 0) return prev;
  const next = { ...prev };
  for (const r of changed) next[r.id] = r;
  for (const id of removed) delete next[id];
  return next;
}

let syncing: Promise<void> | null = null;
let again = false;

/** 처음에는 전체, 그 뒤로는 변경분만 받는다. 동시에 여러 번 불려도 요청은 하나씩만 나간다. */
export function syncNow(): Promise<void> {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = (async () => {
    do {
      again = false;
      const prev = getData();
      const res = await api<SyncResponse>(prev.cursor == null ? '/api/sync' : `/api/sync?cursor=${prev.cursor}`);
      // 요청하는 사이에 낙관적으로 고친 것이 있을 수 있으므로 최신 캐시에 합친다.
      const cur = getData();
      setData(
        res.full
          ? {
              cursor: res.cursor,
              items: byId(res.items),
              shoppingLists: byId(res.shoppingLists),
              gifticons: byId(res.gifticons),
              counts: res.counts,
            }
          : {
              cursor: res.cursor,
              items: merge(cur.items, res.items, res.removed.items),
              shoppingLists: merge(cur.shoppingLists, res.shoppingLists, res.removed.shoppingLists),
              gifticons: merge(cur.gifticons, res.gifticons, res.removed.gifticons),
              counts: res.counts,
            },
      );
    } while (again);
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

// ── 캐시 고치기 ──

type Table = 'items' | 'shoppingLists' | 'gifticons';
type Row<T extends Table> = AppData[T][string];

export function putRows<T extends Table>(table: T, rows: Row<T>[]) {
  if (rows.length === 0) return;
  const cur = getData();
  setData({ ...cur, [table]: { ...cur[table], ...byId(rows as { id: string }[]) } });
}

export function dropRows(table: Table, ids: string[]) {
  if (ids.length === 0) return;
  const cur = getData();
  const next = { ...cur[table] };
  for (const id of ids) delete next[id];
  setData({ ...cur, [table]: next });
}

export function setCounts(patch: Partial<AppData['counts']>) {
  const cur = getData();
  setData({ ...cur, counts: { ...cur.counts, ...patch } });
}

/**
 * 낙관적 변경의 공통 흐름(계획서 8장 첫머리): 화면에 먼저 반영하고 서버에 보낸다.
 * 실패하면 되돌리고 "저장하지 못했어요"를 띄운다. 성공하면 updatedAt만 맞춘다.
 */
export async function optimistic<T extends Table>(
  table: T,
  ids: string[],
  apply: () => void,
  send: () => Promise<MutationResult | void>,
): Promise<boolean> {
  const before = ids.map((id) => getData()[table][id]);
  apply();
  try {
    const res = await send();
    if (res && 'updatedAt' in res) {
      const saved = getData()[table][res.id];
      if (saved) putRows(table, [{ ...saved, updatedAt: res.updatedAt } as Row<T>]);
    }
    return true;
  } catch {
    // 되돌리기: 원래 없던 행은 지우고, 있던 행은 원래 값으로.
    const restore = before.filter((r): r is NonNullable<typeof r> => r != null) as Row<T>[];
    const created = ids.filter((_, i) => before[i] == null);
    putRows(table, restore);
    dropRows(table, created);
    toast('저장하지 못했어요');
    return false;
  }
}

export const newId = (): string => crypto.randomUUID();

// ── 항목(할 일, 살 것, 메모) ──

export function blankItem(type: ItemType, fields: Partial<SyncItem>): SyncItem {
  const now = Date.now();
  const me = myId();
  return {
    id: newId(), type, listId: null, title: '', bodyPreview: type === 'note' ? '' : null, hasBody: false,
    candidateCount: 0, chosenLabel: null, done: false, doneAt: null, dueDate: null, quantity: 1, pinned: false,
    createdBy: me, updatedBy: me, createdAt: now, updatedAt: now, ...fields,
  };
}
