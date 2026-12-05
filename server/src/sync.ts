// 계획서 6.3절: 목록 동기화.
import { and, count, eq, gte, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { NOTE_PREVIEW_LENGTH, archiveCutoffMs } from '@memo/shared';
import type { GifticonComment, SyncGifticon, SyncItem, SyncResponse, SyncShoppingList } from '@memo/shared';
import type { Db } from './db/index.ts';
import { candidates, gifticons, items, shoppingLists } from './db/schema.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** 이보다 오래된 cursor면 전체를 다시 준다(30일 뒤 실제 삭제되는 행을 놓치지 않기 위함). */
const FULL_RESYNC_AFTER_MS = 25 * DAY_MS;
const FINISHED_LIST_KEEP_MS = 7 * DAY_MS;

type ItemRow = typeof items.$inferSelect;
type ListRow = typeof shoppingLists.$inferSelect;
type GifticonRow = typeof gifticons.$inferSelect;

export function toSyncItems(db: Db, rows: ItemRow[]): SyncItem[] {
  const todoIds = rows.filter((r) => r.type === 'todo').map((r) => r.id);
  const counts = new Map<string, number>();
  const labels = new Map<string, string>();
  if (todoIds.length > 0) {
    const grouped = db
      .select({ itemId: candidates.itemId, n: count() })
      .from(candidates)
      .where(and(inArray(candidates.itemId, todoIds), isNull(candidates.deletedAt)))
      .groupBy(candidates.itemId)
      .all();
    for (const g of grouped) counts.set(g.itemId, g.n);
    const chosenIds = rows.map((r) => r.chosenCandidateId).filter((v): v is string => !!v);
    if (chosenIds.length > 0) {
      const chosen = db
        .select({ id: candidates.id, label: candidates.label })
        .from(candidates)
        .where(and(inArray(candidates.id, chosenIds), isNull(candidates.deletedAt)))
        .all();
      for (const c of chosen) labels.set(c.id, c.label);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    type: r.type as SyncItem['type'],
    listId: r.listId,
    title: r.title,
    bodyPreview: r.type === 'note' ? (r.body ?? '').slice(0, NOTE_PREVIEW_LENGTH) : null,
    hasBody: r.type === 'todo' && !!r.body && r.body.trim().length > 0,
    candidateCount: counts.get(r.id) ?? 0,
    chosenLabel: r.chosenCandidateId ? (labels.get(r.chosenCandidateId) ?? null) : null,
    done: r.done,
    doneAt: r.doneAt,
    dueDate: r.dueDate,
    quantity: r.quantity,
    pinned: r.pinned,
    createdBy: r.createdBy,
    updatedBy: r.updatedBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
}

export function toSyncList(r: ListRow): SyncShoppingList {
  return {
    id: r.id, title: r.title, shopDate: r.shopDate, finishedAt: r.finishedAt,
    createdBy: r.createdBy, updatedBy: r.updatedBy, createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

export function parseComments(json: string | null): GifticonComment[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? (v as GifticonComment[]) : [];
  } catch {
    return [];
  }
}

export function toSyncGifticon(r: GifticonRow): SyncGifticon {
  return {
    comments: parseComments(r.comments),
    id: r.id, name: r.name, brand: r.brand, thumbName: r.thumbName, imageName: r.imageName,
    barcodeValue: r.barcodeValue, barcodeFormat: r.barcodeFormat, expiresOn: r.expiresOn, memo: r.memo,
    usedAt: r.usedAt, usedBy: r.usedBy, createdBy: r.createdBy, createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

function readCounts(db: Db, now: number): SyncResponse['counts'] {
  const archived = db
    .select({ n: count() })
    .from(items)
    .where(and(eq(items.type, 'todo'), isNull(items.deletedAt), eq(items.done, true), lt(items.doneAt, archiveCutoffMs(now))))
    .get();
  const used = db
    .select({ n: count() })
    .from(gifticons)
    .where(and(isNull(gifticons.deletedAt), isNotNull(gifticons.usedAt)))
    .get();
  return { archivedTodos: archived?.n ?? 0, usedGifticons: used?.n ?? 0 };
}

export function readSync(db: Db, cursor: number | null, now: number): SyncResponse {
  const empty = { items: [], shoppingLists: [], gifticons: [] };
  const full = cursor == null || now - cursor > FULL_RESYNC_AFTER_MS || cursor > now;

  if (full) {
    const lists = db
      .select()
      .from(shoppingLists)
      .where(and(
        isNull(shoppingLists.deletedAt),
        or(isNull(shoppingLists.finishedAt), gte(shoppingLists.finishedAt, now - FINISHED_LIST_KEEP_MS)),
      ))
      .all();
    const listIds = lists.map((l) => l.id);
    const cutoff = archiveCutoffMs(now);
    const itemRows = db
      .select()
      .from(items)
      .where(and(
        isNull(items.deletedAt),
        or(
          eq(items.type, 'note'),
          and(eq(items.type, 'todo'), or(eq(items.done, false), gte(items.doneAt, cutoff))),
          listIds.length > 0 ? and(eq(items.type, 'shopping'), inArray(items.listId, listIds)) : undefined,
        ),
      ))
      .all();
    const gifticonRows = db
      .select()
      .from(gifticons)
      .where(and(isNull(gifticons.deletedAt), isNull(gifticons.usedAt)))
      .all();
    return {
      cursor: now,
      full: true,
      items: toSyncItems(db, itemRows),
      shoppingLists: lists.map(toSyncList),
      gifticons: gifticonRows.map(toSyncGifticon),
      removed: empty,
      counts: readCounts(db, now),
    };
  }

  // 변경분: 삭제는 updated_at도 함께 올리므로 updated_at만 보면 된다.
  // 같은 밀리초에 생긴 변경을 놓치지 않도록 >= 로 비교한다(받는 쪽은 id로 덮어쓰므로 중복은 무해).
  const changedItems = db.select().from(items).where(gte(items.updatedAt, cursor)).all();
  const changedLists = db.select().from(shoppingLists).where(gte(shoppingLists.updatedAt, cursor)).all();
  const changedGifticons = db.select().from(gifticons).where(gte(gifticons.updatedAt, cursor)).all();

  return {
    cursor: now,
    full: false,
    items: toSyncItems(db, changedItems.filter((r) => r.deletedAt == null)),
    shoppingLists: changedLists.filter((r) => r.deletedAt == null).map(toSyncList),
    gifticons: changedGifticons.filter((r) => r.deletedAt == null).map(toSyncGifticon),
    removed: {
      items: changedItems.filter((r) => r.deletedAt != null).map((r) => r.id),
      shoppingLists: changedLists.filter((r) => r.deletedAt != null).map((r) => r.id),
      gifticons: changedGifticons.filter((r) => r.deletedAt != null).map((r) => r.id),
    },
    counts: readCounts(db, now),
  };
}
