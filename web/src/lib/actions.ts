// 변경 요청. 모두 화면(캐시)에 먼저 반영하고 서버에 보낸다(계획서 8장 첫머리, 5.2절 7·8번).
// 목록을 다시 조회하지 않는다. 상세처럼 따로 받은 데이터는 그 캐시만 고친다.
import { formatLongDate, parseShoppingInput } from '@memo/shared';
import type { CandidateInfo, CandidateKind, GifticonComment, ItemDetail, MutationResult, SyncItem, SyncShoppingList, TrashType } from '@memo/shared';
import { api } from './api.ts';
import { blankItem, dropRows, getData, myId, newId, optimistic, putRows, queryClient, setCounts, syncNow } from './data.ts';
import { toast } from './toast.ts';

const post = <T = MutationResult>(path: string, body: unknown) => api<T>(path, { method: 'POST', body });
const patch = <T = MutationResult>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
const put = <T = MutationResult>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
const del = <T = MutationResult>(path: string) => api<T>(path, { method: 'DELETE' });

const touch = (row: SyncItem, fields: Partial<SyncItem>): SyncItem => ({ ...row, ...fields, updatedBy: myId(), updatedAt: Date.now() });

// ── 할 일 ──

export interface CandidateDraft {
  id: string;
  kind: CandidateKind;
  label: string;
  dateValue: string | null;
  linkUrl: string | null;
  note: string | null;
}

export function createTodo(input: {
  title: string;
  body?: string | null;
  dueDate?: string | null;
  pinned?: boolean;
  candidates?: CandidateDraft[];
}): Promise<boolean> {
  const cands = input.candidates && input.candidates.length >= 2 ? input.candidates : undefined;
  const row = blankItem('todo', {
    title: input.title.trim(),
    hasBody: !!input.body?.trim(),
    candidateCount: cands?.length ?? 0,
    dueDate: input.dueDate ?? null,
    pinned: input.pinned ?? false,
  });
  return optimistic('items', [row.id], () => putRows('items', [row]), () =>
    post('/api/items', {
      id: row.id, type: 'todo', title: row.title, body: input.body?.trim() || null, dueDate: row.dueDate, pinned: row.pinned,
      ...(cands ? { candidates: cands.map(({ label, ...c }) => (c.kind === 'text' ? { ...c, label } : c)) } : {}),
    }));
}

export function setDone(item: SyncItem, done: boolean): Promise<boolean> {
  const now = Date.now();
  return optimistic('items', [item.id], () => putRows('items', [touch(item, { done, doneAt: done ? now : null })]), async () => {
    const res = await patch(`/api/items/${item.id}`, { done });
    // 서버가 기록한 완료 시각으로 맞춘다(보관 판정이 서버와 같아지도록).
    const saved = getData().items[item.id];
    if (saved) putRows('items', [{ ...saved, updatedAt: res.updatedAt, doneAt: saved.done ? res.updatedAt : null }]);
  });
}

export type ItemPatch = Partial<Pick<SyncItem, 'title' | 'dueDate' | 'quantity' | 'pinned'>> & { body?: string | null };

export function editItem(item: SyncItem, fields: ItemPatch): Promise<boolean> {
  const local: Partial<SyncItem> = { ...fields };
  delete (local as { body?: unknown }).body;
  if (fields.body !== undefined) {
    if (item.type === 'todo') local.hasBody = !!fields.body?.trim();
    if (item.type === 'note') local.bodyPreview = (fields.body ?? '').slice(0, 200);
  }
  return optimistic('items', [item.id], () => putRows('items', [touch(item, local)]), () => patch(`/api/items/${item.id}`, fields));
}

export function deleteItem(item: SyncItem): Promise<boolean> {
  return optimistic('items', [item.id], () => dropRows('items', [item.id]), () => del(`/api/items/${item.id}`));
}

// ── 상세(후보와 체크). 상세 캐시를 먼저 고친다. ──

export const detailKey = (id: string) => ['detail', id] as const;

export function fetchDetail(id: string): Promise<ItemDetail> {
  return api<ItemDetail>(`/api/items/${id}`);
}

function editDetail(id: string, fn: (d: ItemDetail) => ItemDetail): ItemDetail | undefined {
  const before = queryClient.getQueryData<ItemDetail>(detailKey(id));
  if (before) queryClient.setQueryData(detailKey(id), fn(before));
  return before;
}

async function withDetail(id: string, fn: (d: ItemDetail) => ItemDetail, send: () => Promise<unknown>): Promise<boolean> {
  const before = editDetail(id, fn);
  try {
    await send();
    return true;
  } catch {
    if (before) queryClient.setQueryData(detailKey(id), before);
    toast('저장하지 못했어요');
    return false;
  }
}

/** 내 체크를 바꾼다. 서버에는 체크한 후보 id 목록을 통째로 보낸다. */
export function toggleCheck(itemId: string, candidateId: string): Promise<boolean> {
  const me = myId();
  const d = queryClient.getQueryData<ItemDetail>(detailKey(itemId));
  if (!d) return Promise.resolve(false);
  const next = d.candidates.map((c) =>
    c.id !== candidateId ? c : { ...c, checkedBy: c.checkedBy.includes(me) ? c.checkedBy.filter((u) => u !== me) : [...c.checkedBy, me] },
  );
  const mine = next.filter((c) => c.checkedBy.includes(me)).map((c) => c.id);
  return withDetail(itemId, (x) => ({ ...x, candidates: next }), () => put(`/api/items/${itemId}/candidate-checks`, { candidateIds: mine }));
}

export function addCandidate(item: SyncItem, draft: Omit<CandidateDraft, 'id'>): Promise<boolean> {
  const id = newId();
  const label = draft.kind === 'date' && draft.dateValue ? formatLongDate(draft.dateValue) : draft.label.trim();
  const info: CandidateInfo = { ...draft, id, label, position: 9999, createdBy: myId(), checkedBy: [] };
  const listRow = getData().items[item.id];
  if (listRow) putRows('items', [touch(listRow, { candidateCount: listRow.candidateCount + 1 })]);
  return withDetail(item.id, (d) => ({ ...d, candidates: [...d.candidates, info] }), () =>
    post(`/api/items/${item.id}/candidates`, { id, kind: draft.kind, label, dateValue: draft.dateValue, linkUrl: draft.linkUrl, note: draft.note }));
}

export function editCandidate(itemId: string, candidateId: string, fields: Partial<Pick<CandidateInfo, 'label' | 'dateValue' | 'linkUrl' | 'note'>>): Promise<boolean> {
  const local = { ...fields, ...(fields.dateValue ? { label: formatLongDate(fields.dateValue) } : {}) };
  return withDetail(itemId, (d) => ({ ...d, candidates: d.candidates.map((c) => (c.id === candidateId ? { ...c, ...local } : c)) }), () =>
    patch(`/api/candidates/${candidateId}`, fields));
}

export function removeCandidate(itemId: string, candidateId: string): Promise<boolean> {
  const listRow = getData().items[itemId];
  const d = queryClient.getQueryData<ItemDetail>(detailKey(itemId));
  const wasChosen = d?.chosenCandidateId === candidateId;
  if (listRow) putRows('items', [touch(listRow, { candidateCount: Math.max(0, listRow.candidateCount - 1), ...(wasChosen ? { chosenLabel: null } : {}) })]);
  return withDetail(itemId, (x) => ({
    ...x, candidates: x.candidates.filter((c) => c.id !== candidateId), chosenCandidateId: wasChosen ? null : x.chosenCandidateId,
  }), () => del(`/api/candidates/${candidateId}`));
}

/** 후보 확정. 날짜 후보를 마감일로 넣을지는 화면이 물어보고 dueDate로 넘긴다. null이면 확정 취소. */
export function chooseCandidate(item: SyncItem, candidate: CandidateInfo | null, dueDate?: string): Promise<boolean> {
  const fields: Partial<SyncItem> = { chosenLabel: candidate?.label ?? null, ...(dueDate ? { dueDate } : {}) };
  editDetail(item.id, (d) => ({ ...d, chosenCandidateId: candidate?.id ?? null, item: { ...d.item, ...fields } }));
  return optimistic('items', [item.id], () => putRows('items', [touch(item, fields)]), () =>
    patch(`/api/items/${item.id}`, { chosenCandidateId: candidate?.id ?? null, ...(dueDate ? { dueDate } : {}) }));
}

// ── 장보기 ──

export function createList(input: { title: string; shopDate: string | null; items?: string[] }): Promise<string | null> {
  const me = myId();
  const now = Date.now();
  const list: SyncShoppingList = { id: newId(), title: input.title.trim(), shopDate: input.shopDate, finishedAt: null, createdBy: me, updatedBy: me, createdAt: now, updatedAt: now };
  const rows = (input.items ?? []).map((text) => {
    const { title, quantity } = parseShoppingInput(text);
    return blankItem('shopping', { listId: list.id, title, quantity });
  });
  putRows('items', rows);
  return optimistic('shoppingLists', [list.id], () => putRows('shoppingLists', [list]), () =>
    post('/api/shopping-lists', { id: list.id, title: list.title, shopDate: list.shopDate, items: rows.map((r) => ({ id: r.id, title: r.title, quantity: r.quantity })) }),
  ).then((ok) => {
    if (!ok) dropRows('items', rows.map((r) => r.id));
    return ok ? list.id : null;
  });
}

/** 살 것 입력: '우유 2' → 우유 ×2 (계획서 8.2절) */
export function addShoppingItem(listId: string, text: string): Promise<boolean> {
  const { title, quantity } = parseShoppingInput(text);
  if (!title) return Promise.resolve(false);
  const row = blankItem('shopping', { listId, title, quantity });
  return optimistic('items', [row.id], () => putRows('items', [row]), () =>
    post('/api/items', { id: row.id, type: 'shopping', listId, title, quantity }));
}

export function editList(list: SyncShoppingList, fields: Partial<Pick<SyncShoppingList, 'title' | 'shopDate'>> & { finished?: boolean }): Promise<boolean> {
  const local: Partial<SyncShoppingList> = { ...fields };
  delete (local as { finished?: unknown }).finished;
  if (fields.finished !== undefined) local.finishedAt = fields.finished ? Date.now() : null;
  return optimistic('shoppingLists', [list.id], () => putRows('shoppingLists', [{ ...list, ...local, updatedBy: myId(), updatedAt: Date.now() }]), () =>
    patch(`/api/shopping-lists/${list.id}`, fields));
}

export function deleteList(list: SyncShoppingList): Promise<boolean> {
  const childIds = Object.values(getData().items).filter((i) => i.listId === list.id).map((i) => i.id);
  const children = childIds.map((id) => getData().items[id]!);
  dropRows('items', childIds);
  return optimistic('shoppingLists', [list.id], () => dropRows('shoppingLists', [list.id]), () => del(`/api/shopping-lists/${list.id}`))
    .then((ok) => {
      if (!ok) putRows('items', children);
      return ok;
    });
}

/** 남은 살 것을 다른 묶음(있는 것 또는 새로 만드는 것)으로 옮기고 끝낸다. 서버 응답 뒤 동기화로 맞춘다. */
export async function moveAndFinish(list: SyncShoppingList, target: { listId: string } | { title: string; shopDate: string | null }): Promise<boolean> {
  const newList = 'listId' in target ? null : { id: newId(), title: target.title.trim(), shopDate: target.shopDate };
  const targetId: string = 'listId' in target ? target.listId : newList!.id;
  const body = newList ? { newList, finish: true } : { targetListId: targetId, finish: true };
  const moving = Object.values(getData().items).filter((i) => i.listId === list.id && !i.done);
  const me = myId();
  const now = Date.now();
  if (newList) {
    putRows('shoppingLists', [{ id: targetId, title: newList.title, shopDate: newList.shopDate, finishedAt: null, createdBy: me, updatedBy: me, createdAt: now, updatedAt: now }]);
  }
  putRows('items', moving.map((i) => ({ ...i, listId: targetId, updatedAt: now })));
  return optimistic('shoppingLists', [list.id], () => putRows('shoppingLists', [{ ...list, finishedAt: now, updatedAt: now }]), () =>
    post(`/api/shopping-lists/${list.id}/move-items`, body).then(() => undefined),
  ).then((ok) => {
    if (!ok) {
      putRows('items', moving);
      if (newList) dropRows('shoppingLists', [targetId]);
    }
    return ok;
  });
}

// ── 메모 ──

/** 새 메모는 제목이나 본문이 있을 때만 저장한다(계획서 8.3절). 만든 id를 돌려준다. */
export function createNote(fields: { title: string; body: string; pinned?: boolean }): Promise<string | null> {
  const row = blankItem('note', { title: fields.title, bodyPreview: fields.body.slice(0, 200), pinned: fields.pinned ?? false });
  return optimistic('items', [row.id], () => putRows('items', [row]), () =>
    post('/api/items', { id: row.id, type: 'note', title: fields.title, body: fields.body, pinned: row.pinned }),
  ).then((ok) => (ok ? row.id : null));
}

// ── 기프티콘 ──

export interface GifticonForm {
  name: string;
  brand: string;
  expiresOn: string;
  memo: string;
  barcodeValue: string | null;
  barcodeFormat: string | null;
  image: Blob;
  thumb: Blob;
}

/** 등록은 이미지 업로드라 낙관적으로 그리지 않는다. 서버가 받은 뒤 동기화로 목록에 넣는다. */
export async function createGifticon(form: GifticonForm): Promise<string> {
  const id = newId();
  const body = new FormData();
  body.set('id', id);
  body.set('name', form.name.trim());
  body.set('brand', form.brand.trim());
  body.set('expiresOn', form.expiresOn);
  if (form.memo.trim()) body.set('memo', form.memo.trim());
  if (form.barcodeValue) body.set('barcodeValue', form.barcodeValue);
  if (form.barcodeValue && form.barcodeFormat) body.set('barcodeFormat', form.barcodeFormat);
  body.set('image', form.image, 'image.jpg');
  body.set('thumb', form.thumb, 'thumb.jpg');
  await api<MutationResult>('/api/gifticons', { method: 'POST', form: body });
  await syncNow().catch(() => {});
  return id;
}

export async function barcodeExists(value: string): Promise<boolean> {
  return (await api<{ exists: boolean }>(`/api/gifticons/barcode-exists?value=${encodeURIComponent(value)}`)).exists;
}

/** 사용 완료. 5초 동안 "되돌리기"를 보여준다(계획서 8.4절). */
export function markGifticonUsed(id: string, onUndo?: () => void): Promise<boolean> {
  const g = getData().gifticons[id];
  if (!g) return Promise.resolve(false);
  const now = Date.now();
  const counts = getData().counts;
  setCounts({ usedGifticons: counts.usedGifticons + 1 });
  return optimistic('gifticons', [id], () => dropRows('gifticons', [id]), () => patch(`/api/gifticons/${id}`, { used: true })).then((ok) => {
    if (!ok) {
      setCounts({ usedGifticons: counts.usedGifticons });
      return false;
    }
    toast('사용 완료로 옮겼어요', {
      durationMs: 5000,
      action: {
        label: '되돌리기',
        run: () => {
          setCounts({ usedGifticons: getData().counts.usedGifticons - 1 });
          void optimistic('gifticons', [id], () => putRows('gifticons', [{ ...g, usedAt: null, usedBy: null, updatedAt: now }]), () =>
            patch(`/api/gifticons/${id}`, { used: false, undo: true }));
          onUndo?.();
        },
      },
    });
    return true;
  });
}

/** "사용함" 목록에서 사용 취소. */
export async function unuseGifticon(id: string): Promise<boolean> {
  try {
    await patch(`/api/gifticons/${id}`, { used: false });
    // 동기화가 되면 개수도 서버 값으로 맞춰진다. 안 됐을 때만 직접 줄인다.
    const synced = await syncNow().then(() => true, () => false);
    if (!synced) setCounts({ usedGifticons: Math.max(0, getData().counts.usedGifticons - 1) });
    return true;
  } catch {
    toast('저장하지 못했어요');
    return false;
  }
}

export function editGifticon(id: string, fields: Partial<{ name: string; brand: string; expiresOn: string; memo: string | null; barcodeValue: string | null; barcodeFormat: string | null }>): Promise<boolean> {
  const g = getData().gifticons[id];
  if (!g) return patch(`/api/gifticons/${id}`, fields).then(() => true, () => (toast('저장하지 못했어요'), false));
  return optimistic('gifticons', [id], () => putRows('gifticons', [{ ...g, ...fields, updatedAt: Date.now() }]), () => patch(`/api/gifticons/${id}`, fields));
}

/** 댓글 쓰기. 사용함 목록의 기프티콘은 기기 목록에 없으므로 서버에만 보낸다(화면이 직접 고쳐 그린다). */
export function addGifticonComment(id: string, comment: GifticonComment): Promise<boolean> {
  const g = getData().gifticons[id];
  const send = () => post<MutationResult>(`/api/gifticons/${id}/comments`, { id: comment.id, text: comment.text });
  if (!g) return send().then(() => true, () => (toast('저장하지 못했어요'), false));
  return optimistic('gifticons', [id], () => putRows('gifticons', [{ ...g, comments: [...(g.comments ?? []), comment], updatedAt: Date.now() }]), send);
}

export function deleteGifticonComment(id: string, commentId: string): Promise<boolean> {
  const g = getData().gifticons[id];
  const send = () => del<MutationResult>(`/api/gifticons/${id}/comments/${commentId}`);
  if (!g) return send().then(() => true, () => (toast('저장하지 못했어요'), false));
  return optimistic('gifticons', [id], () => putRows('gifticons', [{ ...g, comments: (g.comments ?? []).filter((x) => x.id !== commentId), updatedAt: Date.now() }]), send);
}

export function deleteGifticon(id: string): Promise<boolean> {
  return optimistic('gifticons', [id], () => dropRows('gifticons', [id]), () => del(`/api/gifticons/${id}`));
}

// ── 브랜드 후보 ──

export const BRANDS_KEY = ['brands'] as const;
export const hideBrand = (id: string) => del(`/api/brands/${id}`);
export const showBrand = (id: string) => post(`/api/brands/${id}/show`, {});
export const resetBrands = () => post('/api/brands/reset', {});

// ── 휴지통, 활동, 설정 ──

/** 복원한 것은 동기화로 목록에 돌아온다. */
export const restoreTrash = (type: TrashType, id: string) =>
  post(`/api/trash/${type}/${id}/restore`, {}).then(() => syncNow().catch(() => {}));
export const purgeTrash = (type: TrashType, id: string) => del<{ ok: true }>(`/api/trash/${type}/${id}`);
export const markActivitySeen = () => post<{ ok: true }>('/api/activity/seen', {});
