// 목록 데이터와 동기화(계획서 6.3절, 5.2절 6~9번).
// 서버에서 목록을 받는 길은 syncNow 하나뿐이다. 화면은 캐시만 읽고, 변경은 캐시를 먼저 고친 뒤 서버에 보낸다.
import { QueryClient, useQuery } from '@tanstack/react-query';
import type { ItemType, MeResponse, SyncGifticon, SyncItem, SyncResponse, SyncShoppingList } from '@memo/shared';
import { api } from './api.ts';
import { loadLocal, saveLocal } from './local.ts';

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

// ── 변경: 캐시를 먼저 고치고, 서버 응답으로 updatedAt만 맞춘다. 목록을 다시 받지 않는다. ──

function putItem(item: SyncItem) {
  const cur = getData();
  setData({ ...cur, items: { ...cur.items, [item.id]: item } });
}

function dropItem(id: string) {
  const cur = getData();
  const { [id]: _gone, ...rest } = cur.items;
  setData({ ...cur, items: rest });
}

export async function createItem(input: {
  type: ItemType;
  title: string;
  userId: string;
  listId?: string;
  dueDate?: string | null;
  quantity?: number;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  putItem({
    id,
    type: input.type,
    listId: input.listId ?? null,
    title: input.title,
    bodyPreview: input.type === 'note' ? '' : null,
    hasBody: false,
    candidateCount: 0,
    chosenLabel: null,
    done: false,
    doneAt: null,
    dueDate: input.dueDate ?? null,
    quantity: input.quantity ?? 1,
    pinned: false,
    createdBy: input.userId,
    updatedBy: input.userId,
    createdAt: now,
    updatedAt: now,
  });
  try {
    const { userId: _u, ...body } = input;
    const res = await api<{ id: string; updatedAt: number }>('/api/items', { method: 'POST', body: { id, ...body } });
    const saved = getData().items[id];
    if (saved) putItem({ ...saved, updatedAt: res.updatedAt });
  } catch (e) {
    dropItem(id);
    throw e;
  }
  return id;
}

export async function patchItem(
  id: string,
  patch: Partial<Pick<SyncItem, 'title' | 'done' | 'dueDate' | 'quantity' | 'pinned'>>,
  userId: string,
): Promise<void> {
  const before = getData().items[id];
  if (!before) return;
  const now = Date.now();
  const next: SyncItem = { ...before, ...patch, updatedBy: userId, updatedAt: now };
  if (patch.done !== undefined && patch.done !== before.done) next.doneAt = patch.done ? now : null;
  putItem(next);
  try {
    const res = await api<{ id: string; updatedAt: number }>(`/api/items/${id}`, { method: 'PATCH', body: patch });
    const saved = getData().items[id];
    if (saved) {
      const doneChanged = patch.done !== undefined && patch.done !== before.done;
      putItem({ ...saved, updatedAt: res.updatedAt, doneAt: doneChanged && saved.done ? res.updatedAt : saved.doneAt });
    }
  } catch (e) {
    putItem(before);
    throw e;
  }
}
