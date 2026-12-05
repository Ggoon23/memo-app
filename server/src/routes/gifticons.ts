// 기프티콘과 이미지 파일, 브랜드 후보(계획서 6.2절, 8.4절).
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, asc, desc, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { PRESET_BRANDS } from '@memo/shared';
import type { BrandInfo, MutationResult, Page, SyncGifticon } from '@memo/shared';
import { brands, gifticons, notificationLog } from '../db/schema.ts';
import { PAGE_SIZE, badInput, beforeParam, connIdOf, dateString, idString, readJson } from '../ctx.ts';
import type { App, Deps } from '../ctx.ts';
import { parseComments, toSyncGifticon } from '../sync.ts';

/** 본 이미지는 브라우저가 500KB 안팎으로 줄여 올린다. 여유를 두고 1MB까지 받는다. */
const IMAGE_MAX = 1024 * 1024;
const THUMB_MAX = 64 * 1024;
const BARCODE_FORMATS = ['code_128', 'qr_code', 'ean_13', 'itf', 'pdf417'] as const;
/** 저장 이름: 무작위 32자 + .jpg, 썸네일은 _t */
export const FILE_NAME = /^[a-f0-9]{32}(_t)?\.jpg$/;

const metaSchema = z.strictObject({
  id: idString,
  name: z.string().trim().min(1).max(100),
  brand: z.string().trim().max(50),
  expiresOn: dateString,
  memo: z.string().trim().max(500).nullish(),
  barcodeValue: z.string().trim().min(1).max(200).nullish(),
  barcodeFormat: z.enum(BARCODE_FORMATS).nullish(),
});

const patchSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  brand: z.string().trim().max(50).optional(),
  expiresOn: dateString.optional(),
  memo: z.string().trim().max(500).nullable().optional(),
  barcodeValue: z.string().trim().min(1).max(200).nullable().optional(),
  barcodeFormat: z.enum(BARCODE_FORMATS).nullable().optional(),
  /** true: 사용 완료, false: 사용 취소 */
  used: z.boolean().optional(),
  /** 사용 완료 직후 "되돌리기"면 true. 사용 처리와 그 활동 기록을 함께 취소한다. */
  undo: z.boolean().optional(),
});

const commentSchema = z.strictObject({ id: idString, text: z.string().trim().min(1).max(300) });
/** 한 기프티콘의 댓글 수 한도. 넘으면 가장 오래된 것부터 지운다. */
const COMMENT_MAX = 100;

/** 실제 내용이 JPEG인지(시작 FF D8 FF, 끝 FF D9). 확장자나 Content-Type은 믿지 않는다. */
export function isJpeg(buf: Uint8Array): boolean {
  if (buf.length < 4) return false;
  const n = buf.length;
  return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[n - 2] === 0xff && buf[n - 1] === 0xd9;
}

async function readUpload(value: unknown, maxBytes: number): Promise<Uint8Array | null> {
  if (!(value instanceof File) || value.size === 0 || value.size > maxBytes) return null;
  const buf = new Uint8Array(await value.arrayBuffer());
  return isJpeg(buf) ? buf : null;
}

export function registerGifticonRoutes(app: App, deps: Deps) {
  const { db, hub, now, log, uploadsDir } = deps;
  const live = (id: string) => db.select().from(gifticons).where(and(eq(gifticons.id, id), isNull(gifticons.deletedAt))).get();

  /** 브랜드를 썼다고 기록한다. 목록에 없으면 후보에 추가하고, 숨긴 기본 후보면 다시 보이게 한다. */
  const touchBrand = (name: string, t: number) => {
    if (!name) return;
    const row = db.select().from(brands).where(eq(brands.name, name)).get();
    if (row) db.update(brands).set({ lastUsedAt: t, hiddenAt: null }).where(eq(brands.id, row.id)).run();
    else db.insert(brands).values({ id: randomUUID(), name, isPreset: false, lastUsedAt: t }).run();
  };

  app.post('/api/gifticons', async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    if (!form) return badInput(c);
    const meta = metaSchema.safeParse({
      id: form.id, name: form.name, brand: form.brand ?? '', expiresOn: form.expiresOn,
      memo: form.memo || null, barcodeValue: form.barcodeValue || null, barcodeFormat: form.barcodeFormat || null,
    });
    if (!meta.success) return badInput(c);
    const input = meta.data;
    const existing = db.select({ id: gifticons.id, updatedAt: gifticons.updatedAt }).from(gifticons).where(eq(gifticons.id, input.id)).get();
    if (existing) return c.json(existing satisfies MutationResult);

    const image = await readUpload(form.image, IMAGE_MAX);
    const thumb = await readUpload(form.thumb, THUMB_MAX);
    if (!image || !thumb) return badInput(c, 'invalid_image');

    const base = randomBytes(16).toString('hex');
    const imageName = `${base}.jpg`;
    const thumbName = `${base}_t.jpg`;
    // 사진을 읽는 동안 같은 요청이 먼저 끝났을 수 있다(다시 보내기). 여기부터 저장까지는 끊기지 않는다.
    const raced = db.select({ id: gifticons.id, updatedAt: gifticons.updatedAt }).from(gifticons).where(eq(gifticons.id, input.id)).get();
    if (raced) return c.json(raced satisfies MutationResult);
    const userId = c.get('userId');
    const t = now();
    const files = [path.join(uploadsDir, imageName), path.join(uploadsDir, thumbName)];
    try {
      fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(files[0]!, image, { flag: 'wx' });
      fs.writeFileSync(files[1]!, thumb, { flag: 'wx' });
      db.transaction(() => {
        db.insert(gifticons).values({
          id: input.id, name: input.name, brand: input.brand, imageName, thumbName,
          barcodeValue: input.barcodeValue ?? null, barcodeFormat: input.barcodeValue ? (input.barcodeFormat ?? null) : null,
          expiresOn: input.expiresOn, memo: input.memo ?? null,
          createdBy: userId, updatedBy: userId, createdAt: t, updatedAt: t,
        }).run();
        touchBrand(input.brand, t);
      });
    } catch (e) {
      // 저장에 실패하면 주인 없는 파일을 남기지 않는다.
      for (const f of files) fs.rmSync(f, { force: true });
      throw e;
    }
    const connId = connIdOf(c);
    hub.broadcast(['gifticons', 'brands'], connId);
    log.record({ actorId: userId, action: 'create', entityType: 'gifticon', entityId: input.id, parentId: null, title: gifticonTitle(input) }, connId);
    return c.json({ id: input.id, updatedAt: t } satisfies MutationResult, 201);
  });

  // 같은 번호가 있는지(사용한 것 포함). 번호 목록은 내려보내지 않는다(계획서 5.2절 13번).
  app.get('/api/gifticons/barcode-exists', (c) => {
    const value = c.req.query('value')?.trim() ?? '';
    if (!value || value.length > 200) return badInput(c);
    const row = db.select({ id: gifticons.id }).from(gifticons)
      .where(and(eq(gifticons.barcodeValue, value), isNull(gifticons.deletedAt))).get();
    return c.json({ exists: !!row });
  });

  app.get('/api/gifticons/used', (c) => {
    const before = beforeParam(c);
    const rows = db.select().from(gifticons)
      .where(and(isNull(gifticons.deletedAt), isNotNull(gifticons.usedAt), before != null ? lt(gifticons.usedAt, before) : undefined))
      .orderBy(desc(gifticons.usedAt))
      .limit(PAGE_SIZE)
      .all();
    const page: Page<SyncGifticon> = {
      rows: rows.map(toSyncGifticon),
      nextBefore: rows.length === PAGE_SIZE ? rows[rows.length - 1]!.usedAt : null,
    };
    return c.json(page);
  });

  app.patch('/api/gifticons/:id', async (c) => {
    const input = await readJson(c, patchSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const row = live(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    const patch: Partial<typeof gifticons.$inferInsert> = { updatedAt: t, updatedBy: userId };
    if (input.name !== undefined) patch.name = input.name;
    if (input.brand !== undefined) patch.brand = input.brand;
    if (input.expiresOn !== undefined) patch.expiresOn = input.expiresOn;
    if (input.memo !== undefined) patch.memo = input.memo || null;
    if (input.barcodeValue !== undefined) {
      patch.barcodeValue = input.barcodeValue;
      if (input.barcodeValue == null) patch.barcodeFormat = null;
    }
    const nextValue = input.barcodeValue !== undefined ? input.barcodeValue : row.barcodeValue;
    if (input.barcodeFormat !== undefined && nextValue) patch.barcodeFormat = input.barcodeFormat;
    const usedChanged = input.used !== undefined && input.used !== (row.usedAt != null);
    if (usedChanged) {
      patch.usedAt = input.used ? t : null;
      patch.usedBy = input.used ? userId : null;
    }
    db.transaction(() => {
      db.update(gifticons).set(patch).where(eq(gifticons.id, id)).run();
      // 유효기간이 바뀌면 만료 알림을 새 날짜에 맞춰 다시 보낼 수 있게 보낸 기록을 지운다.
      if (input.expiresOn !== undefined && input.expiresOn !== row.expiresOn) {
        db.delete(notificationLog).where(eq(notificationLog.refId, id)).run();
      }
      if (input.brand !== undefined && input.brand !== row.brand) touchBrand(input.brand, t);
    });
    const connId = connIdOf(c);
    hub.broadcast(input.brand !== undefined ? ['gifticons', 'brands'] : ['gifticons'], connId);
    const title = gifticonTitle({ brand: patch.brand ?? row.brand, name: patch.name ?? row.name });
    const base = { actorId: userId, entityType: 'gifticon' as const, entityId: id, parentId: null, title };
    if (usedChanged) {
      if (!input.used && input.undo) {
        // 되돌리기: 기록 자체를 지운다. 2분 안에 취소된 행동은 푸시도 가지 않는다(계획서 8.7절).
        log.cancel(row.usedBy ?? userId, 'use', id, 10 * 60 * 1000);
      } else {
        log.record({ ...base, action: input.used ? 'use' : 'unuse' }, connId);
      }
    }
    const edited = ['name', 'brand', 'expiresOn', 'memo', 'barcodeValue'].some((k) => k in patch);
    if (edited) log.record({ ...base, action: 'update' }, connId);
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // 댓글(금액권 잔액 메모 등). 두 사람 모두 쓰고 지울 수 있다.
  app.post('/api/gifticons/:id/comments', async (c) => {
    const input = await readJson(c, commentSchema);
    if (!input) return badInput(c);
    const id = c.req.param('id');
    const userId = c.get('userId');
    const t = now();
    // 읽고 고쳐 쓰는 사이에 다른 댓글이 끼어들지 않게 한 번에 처리한다.
    const done = db.transaction(() => {
      const row = live(id);
      if (!row) return null;
      const list = parseComments(row.comments);
      // 같은 요청이 다시 온 것이면(재시도) 그대로 둔다.
      if (!list.some((x) => x.id === input.id)) {
        list.push({ id: input.id, by: userId, at: t, text: input.text });
        db.update(gifticons).set({ comments: JSON.stringify(list.slice(-COMMENT_MAX)), updatedAt: t, updatedBy: userId }).where(eq(gifticons.id, id)).run();
      }
      return row;
    });
    if (!done) return c.body(null, 404);
    const connId = connIdOf(c);
    hub.broadcast(['gifticons'], connId);
    log.record({ actorId: userId, action: 'update', entityType: 'gifticon', entityId: id, parentId: null, title: gifticonTitle(done) }, connId);
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  app.delete('/api/gifticons/:id/comments/:commentId', (c) => {
    const id = c.req.param('id');
    const commentId = c.req.param('commentId');
    const userId = c.get('userId');
    const t = now();
    const found = db.transaction(() => {
      const row = live(id);
      if (!row) return false;
      const list = parseComments(row.comments);
      const next = list.filter((x) => x.id !== commentId);
      if (next.length !== list.length) {
        db.update(gifticons).set({ comments: next.length ? JSON.stringify(next) : null, updatedAt: t, updatedBy: userId }).where(eq(gifticons.id, id)).run();
      }
      return true;
    });
    if (!found) return c.body(null, 404);
    hub.broadcast(['gifticons'], connIdOf(c));
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  app.delete('/api/gifticons/:id', (c) => {
    const id = c.req.param('id');
    const row = live(id);
    if (!row) return c.body(null, 404);
    const userId = c.get('userId');
    const t = now();
    db.update(gifticons).set({ deletedAt: t, updatedAt: t, updatedBy: userId }).where(eq(gifticons.id, id)).run();
    const connId = connIdOf(c);
    hub.broadcast(['gifticons'], connId);
    log.record({ actorId: userId, action: 'delete', entityType: 'gifticon', entityId: id, parentId: null, title: gifticonTitle(row) }, connId);
    return c.json({ id, updatedAt: t } satisfies MutationResult);
  });

  // 이미지. 이름이 고유하고 내용이 바뀌지 않으므로 한 번만 받게 한다(계획서 5.2절 21번).
  app.get('/files/:name', (c) => {
    const name = c.req.param('name');
    if (!FILE_NAME.test(name)) return c.body(null, 404);
    let buf: Buffer;
    try {
      buf = fs.readFileSync(path.join(uploadsDir, name));
    } catch {
      return c.body(null, 404);
    }
    return c.body(new Uint8Array(buf), 200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
  });

  // ── 브랜드 후보(두 사람이 공유) ──
  app.get('/api/brands', (c) => {
    const rows = db.select().from(brands).orderBy(asc(brands.name)).all();
    return c.json(rows.map((r): BrandInfo => ({
      id: r.id, name: r.name, isPreset: r.isPreset, hidden: r.hiddenAt != null, lastUsedAt: r.lastUsedAt,
    })));
  });

  // 직접 추가한 후보는 지우고, 기본 후보는 숨긴다. 이미 등록한 기프티콘의 브랜드 값은 바뀌지 않는다.
  app.delete('/api/brands/:id', (c) => {
    const row = db.select().from(brands).where(eq(brands.id, c.req.param('id'))).get();
    if (!row) return c.body(null, 404);
    if (row.isPreset) db.update(brands).set({ hiddenAt: now() }).where(eq(brands.id, row.id)).run();
    else db.delete(brands).where(eq(brands.id, row.id)).run();
    hub.broadcast(['brands'], connIdOf(c));
    return c.json({ id: row.id, updatedAt: now() } satisfies MutationResult);
  });

  app.post('/api/brands/:id/show', (c) => {
    const row = db.select().from(brands).where(eq(brands.id, c.req.param('id'))).get();
    if (!row) return c.body(null, 404);
    db.update(brands).set({ hiddenAt: null }).where(eq(brands.id, row.id)).run();
    hub.broadcast(['brands'], connIdOf(c));
    return c.json({ id: row.id, updatedAt: now() } satisfies MutationResult);
  });

  // 기본 목록 복원: 숨긴 기본 후보를 모두 보이고, 없어진 기본 후보를 다시 넣는다.
  app.post('/api/brands/reset', (c) => {
    db.transaction(() => {
      db.update(brands).set({ hiddenAt: null }).where(eq(brands.isPreset, true)).run();
      for (const name of PRESET_BRANDS) {
        db.insert(brands).values({ id: randomUUID(), name, isPreset: true }).onConflictDoNothing().run();
      }
    });
    hub.broadcast(['brands'], connIdOf(c));
    return c.json({ ok: true });
  });

}

/** 활동 문장에 쓰는 이름: '스타벅스 아메리카노 T' */
function gifticonTitle(g: { brand: string; name: string }): string {
  return g.brand ? `${g.brand} ${g.name}` : g.name;
}
