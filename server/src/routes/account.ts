// 활동 내역, 휴지통, 알림 설정, 푸시 구독(계획서 6.2절, 8.6~8.8절).
import { randomUUID } from 'node:crypto';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { ActivityRow, ItemType, SettingsResponse, TrashRow, TrashType } from '@memo/shared';
import { activity, activityReads, gifticons, items, pushSubscriptions, settings, shoppingLists } from '../db/schema.ts';
import { PAGE_SIZE, badInput, beforeParam, connIdOf, readJson } from '../ctx.ts';
import type { App, Deps } from '../ctx.ts';
import { purgeGifticons, purgeItems, purgeLists } from '../purge.ts';

const settingsSchema = z.strictObject({
  notifyActivity: z.boolean().optional(),
  notifyGifticonDays: z.array(z.number().int().min(0).max(30)).max(5).optional(),
});

/** 푸시를 보낼 수 있는 곳: 브라우저 회사의 푸시 서버만. 서버가 임의의 주소로 요청을 보내지 않게 한다. */
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export function isPushEndpoint(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.port === '' && url.username === '' && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

const subscribeSchema = z.strictObject({
  endpoint: z.string().max(1000).refine(isPushEndpoint, '푸시 서버 주소만'),
  keys: z.strictObject({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export function parseDays(value: string): number[] {
  return value.split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 30);
}

export function registerAccountRoutes(app: App, deps: Deps) {
  const { db, hub, now, log, uploadsDir } = deps;

  // ── 활동: 최신순 30개씩 ──
  app.get('/api/activity', (c) => {
    const before = beforeParam(c);
    const rows = db.select().from(activity)
      .where(before != null ? lt(activity.updatedAt, before) : undefined)
      .orderBy(desc(activity.updatedAt))
      .limit(PAGE_SIZE)
      .all();
    // 누르면 대상 화면으로 가므로, 대상이 남아 있는지 함께 알려준다.
    const ids = (type: string[]) => rows.filter((r) => type.includes(r.entityType)).map((r) => (r.entityType === 'candidate' ? r.parentId! : r.entityId));
    const alive = new Set<string>();
    const itemIds = ids(['todo', 'note', 'shopping_item', 'candidate']);
    if (itemIds.length > 0) {
      for (const r of db.select({ id: items.id }).from(items).where(and(inArray(items.id, itemIds), isNull(items.deletedAt))).all()) alive.add(r.id);
    }
    const listIds = ids(['shopping_list']);
    if (listIds.length > 0) {
      for (const r of db.select({ id: shoppingLists.id }).from(shoppingLists).where(and(inArray(shoppingLists.id, listIds), isNull(shoppingLists.deletedAt))).all()) alive.add(r.id);
    }
    const gIds = ids(['gifticon']);
    if (gIds.length > 0) {
      for (const r of db.select({ id: gifticons.id }).from(gifticons).where(and(inArray(gifticons.id, gIds), isNull(gifticons.deletedAt))).all()) alive.add(r.id);
    }
    const out: ActivityRow[] = rows.map((r) => ({
      ...r,
      exists: alive.has(r.entityType === 'candidate' ? r.parentId ?? '' : r.entityId),
    }));
    return c.json({ rows: out, nextBefore: rows.length === PAGE_SIZE ? rows[rows.length - 1]!.updatedAt : null });
  });

  app.post('/api/activity/seen', (c) => {
    const userId = c.get('userId');
    const t = now();
    db.insert(activityReads).values({ userId, lastSeenAt: t })
      .onConflictDoUpdate({ target: activityReads.userId, set: { lastSeenAt: t } }).run();
    return c.json({ ok: true });
  });

  // ── 휴지통: 지운 최신순 30개씩 ──
  app.get('/api/trash', (c) => {
    const before = beforeParam(c);
    const deletedBefore = (t: { deletedAt: AnySQLiteColumn }) =>
      and(isNotNull(t.deletedAt), before != null ? lt(t.deletedAt, before) : undefined);
    // 묶음과 함께(같은 시각에) 지운 살 것은 묶음 한 줄로만 보여준다. 먼저 따로 지운 살 것은 따로 보인다.
    const itemRows = db.select({
      id: items.id, type: items.type, title: items.title, deletedAt: items.deletedAt, updatedBy: items.updatedBy, listDeletedAt: shoppingLists.deletedAt,
    }).from(items).leftJoin(shoppingLists, eq(shoppingLists.id, items.listId))
      .where(and(deletedBefore(items), or(isNull(shoppingLists.deletedAt), ne(shoppingLists.deletedAt, items.deletedAt))))
      .orderBy(desc(items.deletedAt)).limit(PAGE_SIZE).all();
    const listRows = db.select().from(shoppingLists).where(deletedBefore(shoppingLists)).orderBy(desc(shoppingLists.deletedAt)).limit(PAGE_SIZE).all();
    const gRows = db.select().from(gifticons).where(deletedBefore(gifticons)).orderBy(desc(gifticons.deletedAt)).limit(PAGE_SIZE).all();
    const all: TrashRow[] = [
      ...itemRows.map((r) => ({ type: 'item' as const, id: r.id, itemType: r.type as ItemType, title: r.title, deletedAt: r.deletedAt!, deletedBy: r.updatedBy })),
      ...listRows.map((r) => ({ type: 'list' as const, id: r.id, itemType: null, title: r.title, deletedAt: r.deletedAt!, deletedBy: r.updatedBy })),
      ...gRows.map((r) => ({ type: 'gifticon' as const, id: r.id, itemType: null, title: r.brand ? `${r.brand} ${r.name}` : r.name, deletedAt: r.deletedAt!, deletedBy: r.updatedBy })),
    ].sort((a, b) => b.deletedAt - a.deletedAt);
    const rows = all.slice(0, PAGE_SIZE);
    // 세 표에서 각각 최신 30개를 모아 다시 30개를 고르므로 전체의 최신 30개와 같다.
    return c.json({ rows, nextBefore: rows.length === PAGE_SIZE ? rows[rows.length - 1]!.deletedAt : null });
  });

  const trashType = (v: string): TrashType | null => (v === 'item' || v === 'list' || v === 'gifticon' ? v : null);

  app.post('/api/trash/:type/:id/restore', (c) => {
    const type = trashType(c.req.param('type'));
    const id = c.req.param('id');
    if (!type) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    const restored = { actorId: userId, action: 'restore' as const, entityId: id, parentId: null };
    const connId = connIdOf(c);

    if (type === 'item') {
      const row = db.select().from(items).where(and(eq(items.id, id), isNotNull(items.deletedAt))).get();
      if (!row) return c.body(null, 404);
      db.transaction(() => {
        db.update(items).set({ deletedAt: null, updatedAt: t, updatedBy: userId }).where(eq(items.id, id)).run();
        // 묶음이 지워져 있으면 묶음도 되살린다(살 것은 묶음 없이 있을 수 없다).
        if (row.listId) {
          db.update(shoppingLists).set({ deletedAt: null, updatedAt: t, updatedBy: userId })
            .where(and(eq(shoppingLists.id, row.listId), isNotNull(shoppingLists.deletedAt))).run();
        }
      });
      hub.broadcast(row.listId ? ['items', 'lists'] : ['items'], connId);
      const entityType = row.type === 'shopping' ? 'shopping_item' : (row.type as 'todo' | 'note');
      log.record({ ...restored, entityType, parentId: row.listId, title: row.title }, connId);
    } else if (type === 'list') {
      const row = db.select().from(shoppingLists).where(and(eq(shoppingLists.id, id), isNotNull(shoppingLists.deletedAt))).get();
      if (!row) return c.body(null, 404);
      db.transaction(() => {
        db.update(shoppingLists).set({ deletedAt: null, updatedAt: t, updatedBy: userId }).where(eq(shoppingLists.id, id)).run();
        // 묶음과 함께 지운 살 것(같은 시각)만 되살린다. 그 전에 따로 지운 살 것은 휴지통에 남는다.
        db.update(items).set({ deletedAt: null, updatedAt: t, updatedBy: userId })
          .where(and(eq(items.listId, id), eq(items.deletedAt, row.deletedAt!))).run();
      });
      hub.broadcast(['lists', 'items'], connId);
      log.record({ ...restored, entityType: 'shopping_list', title: row.title }, connId);
    } else {
      const row = db.select().from(gifticons).where(and(eq(gifticons.id, id), isNotNull(gifticons.deletedAt))).get();
      if (!row) return c.body(null, 404);
      db.update(gifticons).set({ deletedAt: null, updatedAt: t, updatedBy: userId }).where(eq(gifticons.id, id)).run();
      hub.broadcast(['gifticons'], connId);
      log.record({ ...restored, entityType: 'gifticon', title: row.brand ? `${row.brand} ${row.name}` : row.name }, connId);
    }
    return c.json({ id, updatedAt: t });
  });

  // 지금 완전 삭제(화면에서 확인을 받은 뒤 부른다). 휴지통에 있는 것만 지울 수 있다.
  app.delete('/api/trash/:type/:id', (c) => {
    const type = trashType(c.req.param('type'));
    const id = c.req.param('id');
    if (!type) return c.body(null, 404);
    if (type === 'item') {
      if (!db.select({ id: items.id }).from(items).where(and(eq(items.id, id), isNotNull(items.deletedAt))).get()) return c.body(null, 404);
      purgeItems(db, [id]);
    } else if (type === 'list') {
      if (!db.select({ id: shoppingLists.id }).from(shoppingLists).where(and(eq(shoppingLists.id, id), isNotNull(shoppingLists.deletedAt))).get()) return c.body(null, 404);
      purgeLists(db, [id]);
    } else {
      if (!db.select({ id: gifticons.id }).from(gifticons).where(and(eq(gifticons.id, id), isNotNull(gifticons.deletedAt))).get()) return c.body(null, 404);
      purgeGifticons(db, [id], uploadsDir);
    }
    // 상대 기기의 휴지통 목록도 다시 읽게 한다.
    hub.broadcast([type === 'gifticon' ? 'gifticons' : type === 'list' ? 'lists' : 'items'], connIdOf(c));
    return c.json({ ok: true });
  });

  // ── 알림 설정 ──
  const readSettings = (userId: string): SettingsResponse => {
    const row = db.select().from(settings).where(eq(settings.userId, userId)).get();
    return {
      notifyActivity: row?.notifyActivity ?? true,
      notifyGifticonDays: parseDays(row?.notifyGifticonDays ?? '7,3,1'),
      vapidPublicKey: deps.vapidPublicKey,
    };
  };

  app.get('/api/settings', (c) => c.json(readSettings(c.get('userId'))));

  app.put('/api/settings', async (c) => {
    const input = await readJson(c, settingsSchema);
    if (!input) return badInput(c);
    const userId = c.get('userId');
    const days = input.notifyGifticonDays ? [...new Set(input.notifyGifticonDays)].sort((a, b) => b - a).join(',') : undefined;
    db.insert(settings).values({ userId, notifyActivity: input.notifyActivity ?? true, notifyGifticonDays: days ?? '7,3,1' })
      .onConflictDoUpdate({
        target: settings.userId,
        set: {
          ...(input.notifyActivity !== undefined ? { notifyActivity: input.notifyActivity } : {}),
          ...(days !== undefined ? { notifyGifticonDays: days } : {}),
        },
      }).run();
    return c.json(readSettings(userId));
  });

  // ── 푸시 구독(기기별 1건) ──
  app.post('/api/push/subscribe', async (c) => {
    const input = await readJson(c, subscribeSchema);
    if (!input) return badInput(c);
    const userId = c.get('userId');
    db.insert(pushSubscriptions).values({
      id: randomUUID(), userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, createdAt: now(),
    }).onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth },
    }).run();
    return c.json({ ok: true });
  });

  app.delete('/api/push/subscribe', async (c) => {
    const input = await readJson(c, z.strictObject({ endpoint: z.string().max(1000) }));
    if (!input) return badInput(c);
    db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, input.endpoint), eq(pushSubscriptions.userId, c.get('userId')))).run();
    return c.json({ ok: true });
  });
}
