// 장보기 묶음(계획서 6.2절, 8.2절).
import { and, desc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { MutationResult, PastListsPage } from '@memo/shared';
import { items, shoppingLists } from '../db/schema.ts';
import { PAGE_SIZE, badInput, beforeParam, connIdOf, dateString, idString, readJson } from '../ctx.ts';
import type { App, Deps } from '../ctx.ts';
import { toSyncItems, toSyncList } from '../sync.ts';

const newItem = z.strictObject({
  id: idString,
  title: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1).max(99).optional(),
});

const createListSchema = z.strictObject({
  id: idString,
  title: z.string().trim().min(1).max(200),
  shopDate: dateString.nullish(),
  /** 새 장보기 화면에서 함께 넣은 살 것 */
  items: z.array(newItem).max(100).optional(),
});

const patchListSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  shopDate: dateString.nullable().optional(),
  /** true: 장보기 끝, false: 다시 열기 */
  finished: z.boolean().optional(),
});

const moveSchema = z.union([
  z.strictObject({ targetListId: idString, finish: z.boolean().optional() }),
  z.strictObject({
    newList: z.strictObject({ id: idString, title: z.string().trim().min(1).max(200), shopDate: dateString.nullish() }),
    finish: z.boolean().optional(),
  }),
]);

export function registerShoppingRoutes(app: App, deps: Deps) {
  const { db, hub, now, log } = deps;
  const liveList = (id: string) =>
    db.select().from(shoppingLists).where(and(eq(shoppingLists.id, id), isNull(shoppingLists.deletedAt))).get();

  app.post('/api/shopping-lists', async (c) => {
    const input = await readJson(c, createListSchema);
    if (!input) return badInput(c);
    const existing = db.select({ id: shoppingLists.id, updatedAt: shoppingLists.updatedAt }).from(shoppingLists)
      .where(eq(shoppingLists.id, input.id)).get();
    if (existing) return c.json(existing satisfies MutationResult);
    const newItems = input.items ?? [];
    if (newItems.length > 0) {
      const ids = newItems.map((i) => i.id);
      if (new Set(ids).size !== ids.length) return badInput(c);
      if (db.select({ id: items.id }).from(items).where(inArray(items.id, ids)).all().length > 0) return badInput(c, 'duplicate_id');
    }
    const userId = c.get('userId');
    const t = now();
    db.transaction((tx) => {
      tx.insert(shoppingLists).values({
        id: input.id, title: input.title, shopDate: input.shopDate ?? null,
        createdBy: userId, updatedBy: userId, createdAt: t, updatedAt: t,
      }).run();
      if (newItems.length > 0) {
        tx.insert(items).values(newItems.map((i) => ({
          id: i.id, type: 'shopping', listId: input.id, title: i.title, quantity: i.quantity ?? 1,
          createdBy: userId, updatedBy: userId, createdAt: t, updatedAt: t,
        }))).run();
      }
    });
    const connId = connIdOf(c);
    hub.broadcast(newItems.length > 0 ? ['lists', 'items'] : ['lists'], connId);
    log.record({ actorId: userId, action: 'create', entityType: 'shopping_list', entityId: input.id, parentId: null, title: input.title }, connId);
    return c.json({ id: input.id, updatedAt: t } satisfies MutationResult, 201);
  });

  app.patch('/api/shopping-lists/:id', async (c) => {
    const input = await readJson(c, patchListSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const row = liveList(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    const patch: Partial<typeof shoppingLists.$inferInsert> = { updatedAt: t, updatedBy: userId };
    if (input.title !== undefined) patch.title = input.title;
    if (input.shopDate !== undefined) patch.shopDate = input.shopDate;
    const finishChanged = input.finished !== undefined && input.finished !== (row.finishedAt != null);
    if (finishChanged) patch.finishedAt = input.finished ? t : null;
    const reopened = finishChanged && !input.finished;
    db.transaction(() => {
      db.update(shoppingLists).set(patch).where(eq(shoppingLists.id, id)).run();
      // 끝낸 지 7일이 지난 묶음의 살 것은 기기에 없다. 다시 열면 살 것도 다시 내려가게 시각을 올린다.
      if (reopened) db.update(items).set({ updatedAt: t }).where(and(eq(items.listId, id), isNull(items.deletedAt))).run();
    });
    const connId = connIdOf(c);
    hub.broadcast(reopened ? ['lists', 'items'] : ['lists'], connId);
    const title = patch.title ?? row.title;
    if (finishChanged) {
      log.record({ actorId: userId, action: input.finished ? 'finish' : 'reopen', entityType: 'shopping_list', entityId: id, parentId: null, title }, connId);
    }
    if (input.title !== undefined || input.shopDate !== undefined) {
      log.record({ actorId: userId, action: 'update', entityType: 'shopping_list', entityId: id, parentId: null, title }, connId);
    }
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // 묶음을 지우면 안의 살 것도 같은 시각으로 지운다. 복원할 때 그 시각으로 함께 되살린다(계획서 3.5절).
  app.delete('/api/shopping-lists/:id', (c) => {
    const id = c.req.param('id');
    const row = liveList(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    db.transaction((tx) => {
      tx.update(shoppingLists).set({ deletedAt: t, updatedAt: t, updatedBy: userId }).where(eq(shoppingLists.id, id)).run();
      tx.update(items).set({ deletedAt: t, updatedAt: t, updatedBy: userId })
        .where(and(eq(items.listId, id), isNull(items.deletedAt))).run();
    });
    const connId = connIdOf(c);
    hub.broadcast(['lists', 'items'], connId);
    log.record({ actorId: userId, action: 'delete', entityType: 'shopping_list', entityId: id, parentId: null, title: row.title }, connId);
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // 지난 장보기: 끝난 묶음을 최근 것부터 30개씩. 카드에 미리보기와 진행도가 있으므로 살 것도 함께 준다.
  app.get('/api/shopping-lists/past', (c) => {
    const before = beforeParam(c);
    const rows = db.select().from(shoppingLists)
      .where(and(
        isNull(shoppingLists.deletedAt),
        isNotNull(shoppingLists.finishedAt),
        before != null ? lt(shoppingLists.finishedAt, before) : undefined,
      ))
      .orderBy(desc(shoppingLists.finishedAt))
      .limit(PAGE_SIZE)
      .all();
    const ids = rows.map((r) => r.id);
    const itemRows = ids.length > 0
      ? db.select().from(items).where(and(inArray(items.listId, ids), isNull(items.deletedAt))).all()
      : [];
    const page: PastListsPage = {
      rows: rows.map(toSyncList),
      items: toSyncItems(db, itemRows),
      nextBefore: rows.length === PAGE_SIZE ? rows[rows.length - 1]!.finishedAt : null,
    };
    return c.json(page);
  });

  // 담지 않은 살 것을 다른 묶음(있는 것 또는 새로 만드는 것)으로 옮긴다. finish면 원래 묶음을 끝낸다.
  app.post('/api/shopping-lists/:id/move-items', async (c) => {
    const input = await readJson(c, moveSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const row = liveList(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    let targetId: string;
    let targetTitle: string;
    if ('targetListId' in input) {
      const target = liveList(input.targetListId);
      if (!target || target.id === id || target.finishedAt != null) return badInput(c, 'target_not_found');
      targetId = target.id;
      targetTitle = target.title;
    } else {
      if (db.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.id, input.newList.id)).get()) {
        return badInput(c, 'duplicate_id');
      }
      targetId = input.newList.id;
      targetTitle = input.newList.title;
    }
    const moved = db.transaction((tx) => {
      if (!('targetListId' in input)) {
        tx.insert(shoppingLists).values({
          id: targetId, title: targetTitle, shopDate: input.newList.shopDate ?? null,
          createdBy: userId, updatedBy: userId, createdAt: t, updatedAt: t,
        }).run();
      }
      const r = tx.update(items).set({ listId: targetId, updatedAt: t, updatedBy: userId })
        .where(and(eq(items.listId, id), eq(items.done, false), isNull(items.deletedAt))).run();
      tx.update(shoppingLists).set({
        updatedAt: t, updatedBy: userId, ...(input.finish ? { finishedAt: row.finishedAt ?? t } : {}),
      }).where(eq(shoppingLists.id, id)).run();
      return r.changes;
    });
    const connId = connIdOf(c);
    hub.broadcast(['lists', 'items'], connId);
    if (!('targetListId' in input)) {
      log.record({ actorId: userId, action: 'create', entityType: 'shopping_list', entityId: targetId, parentId: null, title: targetTitle }, connId);
    }
    if (input.finish && row.finishedAt == null) {
      log.record({ actorId: userId, action: 'finish', entityType: 'shopping_list', entityId: id, parentId: null, title: row.title }, connId);
    }
    return c.json({ id, updatedAt: t, moved, targetListId: targetId });
  });
}
