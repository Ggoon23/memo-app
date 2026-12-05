// 할 일, 살 것, 메모(계획서 6.2절, 8.1~8.3절). 후보와 체크, 완료 보관함, 상세 조회.
import { and, asc, desc, eq, inArray, isNull, lt, max } from 'drizzle-orm';
import { z } from 'zod';
import { archiveCutoffMs, formatLongDate } from '@memo/shared';
import type { ActivityEntity, CandidateInfo, ItemDetail, MutationResult, Page, SyncItem } from '@memo/shared';
import { candidateChecks, candidates, items, shoppingLists } from '../db/schema.ts';
import { PAGE_SIZE, badInput, beforeParam, connIdOf, dateString, httpUrl, idString, readJson } from '../ctx.ts';
import type { App, Deps } from '../ctx.ts';
import { toSyncItems } from '../sync.ts';

const MAX_CANDIDATES = 20;

const candidateInput = z.strictObject({
  id: idString,
  kind: z.enum(['text', 'date']),
  label: z.string().trim().max(100).optional(),
  dateValue: dateString.nullish(),
  linkUrl: httpUrl.nullish(),
  note: z.string().trim().max(500).nullish(),
});
type CandidateInput = z.infer<typeof candidateInput>;

const createItemSchema = z.strictObject({
  id: idString,
  type: z.enum(['todo', 'shopping', 'note']),
  listId: idString.nullish(),
  title: z.string().trim().max(200),
  body: z.string().max(20_000).nullish(),
  dueDate: dateString.nullish(),
  quantity: z.number().int().min(1).max(99).optional(),
  pinned: z.boolean().optional(),
  /** 새 할 일 화면에서 후보를 함께 저장할 때(2개 이상) */
  candidates: z.array(candidateInput).min(2).max(MAX_CANDIDATES).optional(),
});

const patchItemSchema = z.strictObject({
  title: z.string().trim().max(200).optional(),
  body: z.string().max(20_000).nullable().optional(),
  done: z.boolean().optional(),
  dueDate: dateString.nullable().optional(),
  quantity: z.number().int().min(1).max(99).optional(),
  pinned: z.boolean().optional(),
  chosenCandidateId: idString.nullable().optional(),
});

const patchCandidateSchema = z.strictObject({
  label: z.string().trim().max(100).optional(),
  dateValue: dateString.optional(),
  linkUrl: httpUrl.nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

const checksSchema = z.strictObject({ candidateIds: z.array(idString).max(MAX_CANDIDATES) });

/** 후보 입력을 저장할 값으로 바꾼다. 날짜 후보의 이름은 날짜로 만든다. 틀리면 null. */
function candidateValues(input: Pick<CandidateInput, 'kind' | 'label' | 'dateValue'>): { label: string; dateValue: string | null } | null {
  if (input.kind === 'date') {
    if (!input.dateValue) return null;
    return { label: formatLongDate(input.dateValue), dateValue: input.dateValue };
  }
  const label = input.label?.trim() ?? '';
  if (!label) return null;
  return { label, dateValue: null };
}

const entityOf = (type: string): ActivityEntity => (type === 'shopping' ? 'shopping_item' : (type as ActivityEntity));

export function registerItemRoutes(app: App, deps: Deps) {
  const { db, hub, now, log } = deps;

  const liveItem = (id: string) => db.select().from(items).where(and(eq(items.id, id), isNull(items.deletedAt))).get();
  const listTitle = (listId: string | null) =>
    listId ? db.select({ title: shoppingLists.title }).from(shoppingLists).where(eq(shoppingLists.id, listId)).get()?.title : undefined;
  const liveCandidates = (itemId: string) =>
    db.select().from(candidates).where(and(eq(candidates.itemId, itemId), isNull(candidates.deletedAt))).orderBy(asc(candidates.position)).all();

  // ── 생성 ──
  app.post('/api/items', async (c) => {
    const input = await readJson(c, createItemSchema);
    if (!input) return badInput(c);
    const userId = c.get('userId');
    const t = now();

    // 같은 id로 다시 오면 기존 행을 돌려준다(재시도 안전, 계획서 3.3절).
    const existing = db.select({ id: items.id, updatedAt: items.updatedAt }).from(items).where(eq(items.id, input.id)).get();
    if (existing) return c.json(existing satisfies MutationResult);

    let parentTitle: string | undefined;
    if (input.type === 'shopping') {
      if (!input.listId) return badInput(c, 'list_required');
      const list = db.select().from(shoppingLists).where(and(eq(shoppingLists.id, input.listId), isNull(shoppingLists.deletedAt))).get();
      if (!list) return badInput(c, 'list_not_found');
      parentTitle = list.title;
    }
    if (input.type !== 'note' && input.title.length === 0) return badInput(c, 'title_required');
    if (input.type === 'note' && input.title.length === 0 && !input.body?.trim()) return badInput(c, 'empty_note');

    let candidateRows: (typeof candidates.$inferInsert)[] = [];
    if (input.candidates) {
      if (input.type !== 'todo') return badInput(c);
      const kind = input.candidates[0]!.kind;
      if (input.candidates.some((x) => x.kind !== kind)) return badInput(c, 'kind_mismatch');
      const ids = new Set(input.candidates.map((x) => x.id));
      if (ids.size !== input.candidates.length) return badInput(c);
      const taken = db.select({ id: candidates.id }).from(candidates).where(inArray(candidates.id, [...ids])).all();
      if (taken.length > 0) return badInput(c, 'duplicate_id');
      for (const [i, x] of input.candidates.entries()) {
        const v = candidateValues(x);
        if (!v) return badInput(c);
        candidateRows.push({
          id: x.id, itemId: input.id, kind: x.kind, ...v, linkUrl: x.linkUrl ?? null, note: x.note || null,
          position: i, createdBy: userId, createdAt: t, updatedAt: t,
        });
      }
    }

    db.transaction((tx) => {
      tx.insert(items).values({
        id: input.id,
        type: input.type,
        listId: input.type === 'shopping' ? input.listId! : null,
        title: input.title,
        body: input.type === 'shopping' ? null : (input.body ?? null),
        dueDate: input.type === 'todo' ? (input.dueDate ?? null) : null,
        quantity: input.type === 'shopping' ? (input.quantity ?? 1) : 1,
        pinned: input.type === 'shopping' ? false : (input.pinned ?? false),
        createdBy: userId,
        updatedBy: userId,
        createdAt: t,
        updatedAt: t,
      }).run();
      if (candidateRows.length > 0) tx.insert(candidates).values(candidateRows).run();
    });

    const connId = connIdOf(c);
    hub.broadcast(['items'], connId);
    log.record({
      actorId: userId, action: 'create', entityType: entityOf(input.type), entityId: input.id,
      parentId: input.listId ?? null, title: input.title, context: parentTitle,
    }, connId);
    return c.json({ id: input.id, updatedAt: t } satisfies MutationResult, 201);
  });

  // ── 완료 보관함(30개씩). /api/items/:id보다 먼저 등록해야 한다. ──
  app.get('/api/items/archive', (c) => {
    const t = now();
    const before = beforeParam(c);
    const cutoff = archiveCutoffMs(t);
    const limit = before != null && before < cutoff ? before : cutoff;
    const rows = db
      .select()
      .from(items)
      .where(and(eq(items.type, 'todo'), isNull(items.deletedAt), eq(items.done, true), lt(items.doneAt, limit)))
      .orderBy(desc(items.doneAt))
      .limit(PAGE_SIZE)
      .all();
    const page: Page<SyncItem> = {
      rows: toSyncItems(db, rows),
      nextBefore: rows.length === PAGE_SIZE ? rows[rows.length - 1]!.doneAt : null,
    };
    return c.json(page);
  });

  // ── 상세(본문 전체, 후보, 체크한 사람) ──
  app.get('/api/items/:id', (c) => {
    const row = liveItem(c.req.param('id'));
    if (!row) return c.body(null, 404);
    const cands = row.type === 'todo' ? liveCandidates(row.id) : [];
    const checks = cands.length > 0
      ? db.select().from(candidateChecks).where(inArray(candidateChecks.candidateId, cands.map((x) => x.id))).all()
      : [];
    const detail: ItemDetail = {
      item: toSyncItems(db, [row])[0]!,
      body: row.body,
      chosenCandidateId: row.chosenCandidateId,
      candidates: cands.map((x): CandidateInfo => ({
        id: x.id, kind: x.kind as CandidateInfo['kind'], label: x.label, dateValue: x.dateValue, linkUrl: x.linkUrl,
        note: x.note, position: x.position, createdBy: x.createdBy,
        checkedBy: checks.filter((k) => k.candidateId === x.id).sort((a, b) => a.createdAt - b.createdAt).map((k) => k.userId),
      })),
    };
    return c.json(detail);
  });

  // ── 수정 ──
  app.patch('/api/items/:id', async (c) => {
    const input = await readJson(c, patchItemSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const row = liveItem(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    const patch: Partial<typeof items.$inferInsert> = { updatedAt: t, updatedBy: userId };

    if (input.title !== undefined) {
      if (row.type !== 'note' && input.title.length === 0) return badInput(c, 'title_required');
      patch.title = input.title;
    }
    if (input.body !== undefined && row.type !== 'shopping') patch.body = input.body;
    if (input.dueDate !== undefined && row.type === 'todo') patch.dueDate = input.dueDate;
    if (input.quantity !== undefined && row.type === 'shopping') patch.quantity = input.quantity;
    if (input.pinned !== undefined && row.type !== 'shopping') patch.pinned = input.pinned;
    const doneChanged = input.done !== undefined && input.done !== row.done && row.type !== 'note';
    if (doneChanged) {
      patch.done = input.done;
      patch.doneAt = input.done ? t : null;
    }
    let chosenLabel: string | undefined;
    const chosenChanged = input.chosenCandidateId !== undefined && input.chosenCandidateId !== row.chosenCandidateId && row.type === 'todo';
    if (chosenChanged) {
      if (input.chosenCandidateId) {
        const cand = db.select().from(candidates)
          .where(and(eq(candidates.id, input.chosenCandidateId), eq(candidates.itemId, id), isNull(candidates.deletedAt))).get();
        if (!cand) return badInput(c, 'candidate_not_found');
        chosenLabel = cand.label;
      }
      patch.chosenCandidateId = input.chosenCandidateId;
    }
    db.update(items).set(patch).where(eq(items.id, id)).run();

    const connId = connIdOf(c);
    // 메모 자동 저장처럼 같은 항목이 계속 바뀌면 신호를 10초에 한 번으로 줄인다(계획서 5.2절 17번).
    if (row.type === 'note') hub.broadcastThrottled(`item:${id}`, ['items', `detail:${id}`], connId);
    else hub.broadcast(['items', `detail:${id}`], connId);

    const title = patch.title ?? row.title;
    const base = { actorId: userId, entityId: id, title, parentId: row.listId };
    if (doneChanged) {
      if (row.type === 'todo') {
        log.record({ ...base, action: input.done ? 'complete' : 'uncomplete', entityType: 'todo' }, connId);
      } else if (input.done) {
        log.record({ ...base, action: 'check', entityType: 'shopping_item', context: listTitle(row.listId) }, connId);
      }
    }
    if (chosenChanged && chosenLabel) {
      log.record({ ...base, action: 'candidate_choose', entityType: 'todo', context: title, result: chosenLabel }, connId);
    }
    const edited = ['title', 'body', 'dueDate', 'quantity'].some((k) => k in patch);
    if (edited) log.record({ ...base, action: 'update', entityType: entityOf(row.type), context: listTitle(row.listId) }, connId);

    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // ── 삭제(휴지통으로) ──
  app.delete('/api/items/:id', (c) => {
    const id = c.req.param('id');
    const row = liveItem(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    // 삭제도 updated_at을 올려야 변경분 동기화에 잡힌다.
    db.update(items).set({ deletedAt: t, updatedAt: t, updatedBy: userId }).where(eq(items.id, id)).run();
    const connId = connIdOf(c);
    hub.broadcast(['items'], connId);
    log.record({
      actorId: userId, action: 'delete', entityType: entityOf(row.type), entityId: id, parentId: row.listId,
      title: row.title, context: listTitle(row.listId),
    }, connId);
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // ── 후보 ──
  app.post('/api/items/:id/candidates', async (c) => {
    const input = await readJson(c, candidateInput);
    if (!input) return badInput(c);
    const itemId = c.req.param('id');
    const row = liveItem(itemId);
    if (!row || row.type !== 'todo') return c.body(null, 404);

    const existing = db.select({ id: candidates.id, updatedAt: candidates.updatedAt, itemId: candidates.itemId })
      .from(candidates).where(eq(candidates.id, input.id)).get();
    if (existing) {
      if (existing.itemId !== itemId) return badInput(c, 'duplicate_id');
      return c.json({ id: existing.id, updatedAt: existing.updatedAt } satisfies MutationResult);
    }
    const current = liveCandidates(itemId);
    if (current.length >= MAX_CANDIDATES) return badInput(c, 'too_many');
    if (current.length > 0 && current[0]!.kind !== input.kind) return badInput(c, 'kind_mismatch');
    const v = candidateValues(input);
    if (!v) return badInput(c);
    const userId = c.get('userId');
    const t = now();
    const pos = db.select({ p: max(candidates.position) }).from(candidates).where(eq(candidates.itemId, itemId)).get()?.p;
    db.transaction((tx) => {
      tx.insert(candidates).values({
        id: input.id, itemId, kind: input.kind, ...v, linkUrl: input.linkUrl ?? null, note: input.note || null,
        position: (pos ?? -1) + 1, createdBy: userId, createdAt: t, updatedAt: t,
      }).run();
      tx.update(items).set({ updatedAt: t, updatedBy: userId }).where(eq(items.id, itemId)).run();
    });
    const connId = connIdOf(c);
    hub.broadcast(['items', `detail:${itemId}`], connId);
    log.record({
      actorId: userId, action: 'candidate_add', entityType: 'candidate', entityId: input.id, parentId: itemId,
      title: v.label, context: row.title,
    }, connId);
    return c.json({ id: input.id, updatedAt: t } satisfies MutationResult, 201);
  });

  app.patch('/api/candidates/:id', async (c) => {
    const input = await readJson(c, patchCandidateSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const cand = db.select().from(candidates).where(and(eq(candidates.id, id), isNull(candidates.deletedAt))).get();
    if (!cand || !liveItem(cand.itemId)) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    const patch: Partial<typeof candidates.$inferInsert> = { updatedAt: t };
    if (cand.kind === 'date' && input.dateValue !== undefined) {
      patch.dateValue = input.dateValue;
      patch.label = formatLongDate(input.dateValue);
    }
    if (cand.kind === 'text' && input.label !== undefined) {
      if (!input.label) return badInput(c);
      patch.label = input.label;
    }
    if (input.linkUrl !== undefined) patch.linkUrl = input.linkUrl;
    if (input.note !== undefined) patch.note = input.note || null;
    if (input.position !== undefined) patch.position = input.position;
    db.transaction((tx) => {
      tx.update(candidates).set(patch).where(eq(candidates.id, id)).run();
      tx.update(items).set({ updatedAt: t, updatedBy: userId }).where(eq(items.id, cand.itemId)).run();
    });
    hub.broadcast(['items', `detail:${cand.itemId}`], connIdOf(c));
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  app.delete('/api/candidates/:id', (c) => {
    const id = c.req.param('id');
    const cand = db.select().from(candidates).where(and(eq(candidates.id, id), isNull(candidates.deletedAt))).get();
    if (!cand) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    db.transaction((tx) => {
      tx.update(candidates).set({ deletedAt: t, updatedAt: t }).where(eq(candidates.id, id)).run();
      tx.delete(candidateChecks).where(eq(candidateChecks.candidateId, id)).run();
      // 확정된 후보를 지우면 확정도 풀린다.
      const item = tx.select({ chosen: items.chosenCandidateId }).from(items).where(eq(items.id, cand.itemId)).get();
      tx.update(items).set({
        updatedAt: t, updatedBy: userId, ...(item?.chosen === id ? { chosenCandidateId: null } : {}),
      }).where(eq(items.id, cand.itemId)).run();
    });
    hub.broadcast(['items', `detail:${cand.itemId}`], connIdOf(c));
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // 내 체크를 통째로 바꾼다(계획서 6.2절).
  app.put('/api/items/:id/candidate-checks', async (c) => {
    const input = await readJson(c, checksSchema);
    if (!input) return badInput(c);
    const itemId = c.req.param('id');
    const row = liveItem(itemId);
    if (!row || row.type !== 'todo') return c.body(null, 404);
    const all = liveCandidates(itemId).map((x) => x.id);
    const wanted = [...new Set(input.candidateIds)];
    if (wanted.some((id) => !all.includes(id))) return badInput(c, 'candidate_not_found');
    const userId = c.get('userId');
    const t = now();
    const before = all.length > 0
      ? db.select({ id: candidateChecks.candidateId }).from(candidateChecks)
          .where(and(eq(candidateChecks.userId, userId), inArray(candidateChecks.candidateId, all))).all().map((r) => r.id)
      : [];
    // 바뀐 것만 지우고 넣는다. 이미 체크했던 것은 처음 체크한 시각이 남는다(아바타 순서).
    const removed = before.filter((id) => !wanted.includes(id));
    const added = wanted.filter((id) => !before.includes(id));
    db.transaction((tx) => {
      if (removed.length > 0) {
        tx.delete(candidateChecks).where(and(eq(candidateChecks.userId, userId), inArray(candidateChecks.candidateId, removed))).run();
      }
      if (added.length > 0) {
        tx.insert(candidateChecks).values(added.map((candidateId) => ({ candidateId, userId, createdAt: t }))).run();
      }
    });
    const connId = connIdOf(c);
    if (removed.length > 0 || added.length > 0) hub.broadcast([`detail:${itemId}`], connId);
    if (added.length > 0) {
      log.record({
        actorId: userId, action: 'candidate_check', entityType: 'todo', entityId: itemId, parentId: null,
        title: row.title, context: row.title,
      }, connId);
    }
    return c.json({ id: itemId, updatedAt: t } satisfies MutationResult);
  });

}
