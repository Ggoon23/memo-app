import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import { getConnInfo } from '@hono/node-server/conninfo';
import { z } from 'zod';
import { isDateString } from '@memo/shared';
import type { MeResponse, UserInfo } from '@memo/shared';
import {
  AttemptLimiter, SESSION_MAX_AGE_SEC, checkSession, createSession, findUserByInviteCode, sha256,
} from './auth.ts';
import type { Db } from './db/index.ts';
import { activity, activityReads, items, sessions, shoppingLists, users } from './db/schema.ts';
import { Hub } from './hub.ts';
import { readSync } from './sync.ts';

export interface AppOptions {
  db: Db;
  isProd?: boolean;
  trustProxy?: boolean;
  /** 테스트에서 시각을 고정할 때 쓴다 */
  now?: () => number;
  hub?: Hub;
}

type Env = { Variables: { userId: string; sessionId: string } };

/** 세션 없이 열 수 있는 API */
const PUBLIC_API = new Set(['/api/invite', '/api/auth-check']);
/** 앱 화면 주소. 세션 없이 오면 /invite로 보낸다. 화면을 추가하면 여기에도 넣는다. */
const APP_ROUTES = ['/', '/calendar', '/gifticons', '/more', '/memo', '/todo', '/shopping', '/new'];

const dateString = z.string().refine(isDateString, '날짜 형식이 아닙니다');
const idString = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);

const createItemSchema = z.strictObject({
  id: idString,
  type: z.enum(['todo', 'shopping', 'note']),
  listId: idString.nullish(),
  title: z.string().trim().max(200),
  body: z.string().max(20_000).nullish(),
  dueDate: dateString.nullish(),
  quantity: z.number().int().min(1).max(99).optional(),
  pinned: z.boolean().optional(),
});

const patchItemSchema = z.strictObject({
  title: z.string().trim().max(200).optional(),
  body: z.string().max(20_000).nullable().optional(),
  done: z.boolean().optional(),
  dueDate: dateString.nullable().optional(),
  quantity: z.number().int().min(1).max(99).optional(),
  pinned: z.boolean().optional(),
});

export function createApp(opts: AppOptions) {
  const { db } = opts;
  const isProd = opts.isProd ?? false;
  const now = opts.now ?? Date.now;
  const hub = opts.hub ?? new Hub();
  const limiter = new AttemptLimiter();
  const cookieName = isProd ? '__Host-sid' : 'sid';

  const app = new Hono<Env>();

  const clientIp = (c: Context): string => {
    if (opts.trustProxy) {
      const xff = c.req.header('x-forwarded-for');
      if (xff) return xff.split(',')[0]!.trim();
    }
    try {
      return getConnInfo(c).remote.address ?? 'unknown';
    } catch {
      return 'unknown';
    }
  };

  const writeSessionCookie = (c: Context, token: string) => {
    setCookie(c, cookieName, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SEC,
    });
  };

  const connIdOf = (c: Context): string | null => c.req.header('x-conn-id') ?? null;

  app.onError((err, c) => {
    console.error('[오류]', c.req.method, c.req.path, err instanceof Error ? err.message : err);
    return c.body(null, 500);
  });
  app.notFound((c) => c.body(null, 404));

  // 계획서 3.2절: 상태를 바꾸는 요청은 Origin이 자기 도메인인지 확인한다.
  app.use('/api/*', async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const origin = c.req.header('origin');
      const host = c.req.header('x-forwarded-host') ?? c.req.header('host');
      if (origin) {
        let originHost = '';
        try {
          originHost = new URL(origin).host;
        } catch {
          return c.body(null, 403);
        }
        if (originHost !== host) return c.body(null, 403);
      } else if (isProd) {
        return c.body(null, 403);
      }
    }
    await next();
  });

  // 세션 확인. 없으면 본문 없는 401.
  app.use('/api/*', async (c, next) => {
    if (PUBLIC_API.has(c.req.path)) return next();
    const token = getCookie(c, cookieName);
    const session = checkSession(db, token, now());
    if (!session) return c.body(null, 401);
    if (session.renewed && token) writeSessionCookie(c, token);
    c.set('userId', session.userId);
    c.set('sessionId', session.sessionId);
    await next();
  });

  // ── 인증 ─────────────────────────────────────────────

  app.post('/api/invite', async (c) => {
    const ip = clientIp(c);
    const t = now();
    const blocked = limiter.blockedFor(ip, t);
    if (blocked > 0) {
      c.header('Retry-After', String(blocked));
      return c.json({ error: 'too_many_attempts', retryAfterSec: blocked }, 429);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = z.object({ code: z.string().max(64) }).safeParse(body);
    const userId = parsed.success ? findUserByInviteCode(db, parsed.data.code) : null;
    if (!userId) {
      const remaining = limiter.fail(ip, t);
      if (remaining === 0) {
        const retryAfterSec = limiter.blockedFor(ip, t);
        c.header('Retry-After', String(retryAfterSec));
        return c.json({ error: 'too_many_attempts', retryAfterSec }, 429);
      }
      return c.json({ error: 'invalid_code', remaining }, 401);
    }
    writeSessionCookie(c, createSession(db, userId, c.req.header('user-agent'), t));
    return c.json({ ok: true });
  });

  app.post('/api/logout', (c) => {
    db.delete(sessions).where(eq(sessions.id, c.get('sessionId'))).run();
    deleteCookie(c, cookieName, { path: '/', secure: isProd });
    return c.json({ ok: true });
  });

  // Caddy forward_auth가 정적 파일을 주기 전에 부른다(계획서 4.3절). 응답 본문은 항상 없다.
  app.get('/api/auth-check', (c) => {
    const token = getCookie(c, cookieName);
    if (checkSession(db, token, now())) return c.body(null, 204);
    const uri = c.req.header('x-forwarded-uri') ?? '/';
    const pathname = uri.split('?')[0] ?? '/';
    const isAppRoute = APP_ROUTES.some((r) => pathname === r || (r !== '/' && pathname.startsWith(r + '/')));
    if (isAppRoute) {
      return c.body(null, 302, { Location: '/invite' });
    }
    if (pathname.startsWith('/assets/') || pathname === '/sw.js' || pathname.startsWith('/workbox-')) {
      return c.body(null, 401);
    }
    return c.body(null, 404);
  });

  app.get('/api/me', (c) => {
    const userId = c.get('userId');
    const all = db.select({ id: users.id, name: users.name, color: users.color }).from(users).all();
    const me = all.find((u) => u.id === userId) as UserInfo;
    const partner = all.find((u) => u.id !== userId) ?? null;
    const seen = db.select().from(activityReads).where(eq(activityReads.userId, userId)).get();
    const unread = db
      .select({ id: activity.id })
      .from(activity)
      .where(and(ne(activity.actorId, userId), gt(activity.updatedAt, seen?.lastSeenAt ?? 0)))
      .limit(1)
      .get();
    const res: MeResponse = { me, partner, hasUnreadActivity: !!unread };
    return c.json(res);
  });

  // ── 동기화와 신호 ─────────────────────────────────────

  app.get('/api/sync', (c) => {
    const raw = c.req.query('cursor');
    const cursor = raw && /^\d{1,16}$/.test(raw) ? Number(raw) : null;
    return c.json(readSync(db, cursor, now()));
  });

  app.get('/api/events', (c) => {
    const userId = c.get('userId');
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      const connId = randomUUID();
      let open = true;
      const remove = hub.add(connId, userId, (data) => {
        void stream.writeSSE({ data });
      });
      stream.onAbort(() => {
        open = false;
        remove();
      });
      // 첫 메시지로 연결 id를 알려준다. 클라이언트는 변경 요청에 X-Conn-Id로 붙인다.
      await stream.writeSSE({ data: JSON.stringify({ conn: connId }) });
      while (open) {
        await stream.sleep(30_000);
        if (open) await stream.write(': ping\n\n');
      }
      remove();
    });
  });

  // ── 항목(할 일, 살 것, 메모): 기본 생성·수정·삭제 ─────────────
  // 후보, 상세 조회, 보관함, 활동 기록은 계획서 10장의 2단계 이후에 붙인다.

  app.post('/api/items', async (c) => {
    const parsed = createItemSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const input = parsed.data;
    const userId = c.get('userId');
    const t = now();

    // 같은 id로 다시 오면 기존 행을 돌려준다(재시도 안전, 계획서 3.3절).
    const existing = db.select({ id: items.id, updatedAt: items.updatedAt }).from(items).where(eq(items.id, input.id)).get();
    if (existing) return c.json(existing);

    if (input.type === 'shopping') {
      if (!input.listId) return c.json({ error: 'list_required' }, 400);
      const list = db
        .select({ id: shoppingLists.id })
        .from(shoppingLists)
        .where(and(eq(shoppingLists.id, input.listId), isNull(shoppingLists.deletedAt)))
        .get();
      if (!list) return c.json({ error: 'list_not_found' }, 400);
    }
    if (input.type !== 'note' && input.title.length === 0) return c.json({ error: 'title_required' }, 400);

    db.insert(items).values({
      id: input.id,
      type: input.type,
      listId: input.type === 'shopping' ? input.listId! : null,
      title: input.title,
      body: input.body ?? null,
      dueDate: input.type === 'todo' ? (input.dueDate ?? null) : null,
      quantity: input.quantity ?? 1,
      pinned: input.pinned ?? false,
      createdBy: userId,
      updatedBy: userId,
      createdAt: t,
      updatedAt: t,
    }).run();
    hub.broadcast(['items'], connIdOf(c));
    return c.json({ id: input.id, updatedAt: t }, 201);
  });

  app.patch('/api/items/:id', async (c) => {
    const parsed = patchItemSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const id = c.req.param('id');
    const row = db.select().from(items).where(and(eq(items.id, id), isNull(items.deletedAt))).get();
    if (!row) return c.body(null, 404);
    const input = parsed.data;
    const t = now();
    const patch: Partial<typeof items.$inferInsert> = { updatedAt: t, updatedBy: c.get('userId') };
    if (input.title !== undefined) patch.title = input.title;
    if (input.body !== undefined) patch.body = input.body;
    if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
    if (input.quantity !== undefined) patch.quantity = input.quantity;
    if (input.pinned !== undefined) patch.pinned = input.pinned;
    if (input.done !== undefined && input.done !== row.done) {
      patch.done = input.done;
      patch.doneAt = input.done ? t : null;
    }
    db.update(items).set(patch).where(eq(items.id, id)).run();
    // 메모 자동 저장처럼 같은 항목이 계속 바뀌면 신호를 10초에 한 번으로 줄인다.
    if (row.type === 'note') hub.broadcastThrottled(`item:${id}`, ['items', `detail:${id}`], connIdOf(c));
    else hub.broadcast(['items', `detail:${id}`], connIdOf(c));
    return c.json({ id, updatedAt: t });
  });

  app.delete('/api/items/:id', (c) => {
    const id = c.req.param('id');
    const row = db.select({ id: items.id }).from(items).where(and(eq(items.id, id), isNull(items.deletedAt))).get();
    if (!row) return c.body(null, 404);
    const t = now();
    // 삭제도 updated_at을 올려야 변경분 동기화에 잡힌다.
    db.update(items).set({ deletedAt: t, updatedAt: t, updatedBy: c.get('userId') }).where(eq(items.id, id)).run();
    hub.broadcast(['items'], connIdOf(c));
    return c.json({ id, updatedAt: t });
  });

  return app;
}

export { sha256 };
