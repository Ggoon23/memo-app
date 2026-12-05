import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { and, eq, gt, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import { getConnInfo } from '@hono/node-server/conninfo';
import { z } from 'zod';
import type { MeResponse, UserInfo } from '@memo/shared';
import { ActivityLog } from './activity.ts';
import {
  AttemptLimiter, SESSION_MAX_AGE_SEC, checkSession, createSession, findUserByInviteCode, sha256,
} from './auth.ts';
import type { Deps, Env } from './ctx.ts';
import type { Db } from './db/index.ts';
import { activity, activityReads, sessions, users } from './db/schema.ts';
import { Hub } from './hub.ts';
import { registerAccountRoutes } from './routes/account.ts';
import { registerCalendarRoutes } from './routes/calendar.ts';
import { registerGifticonRoutes } from './routes/gifticons.ts';
import { registerItemRoutes } from './routes/items.ts';
import { registerShoppingRoutes } from './routes/shopping.ts';
import { readSync } from './sync.ts';

export interface AppOptions {
  db: Db;
  isProd?: boolean;
  trustProxy?: boolean;
  /** 테스트에서 시각을 고정할 때 쓴다 */
  now?: () => number;
  hub?: Hub;
  log?: ActivityLog;
  /** 기프티콘 이미지 폴더. 기본값: 운영은 DATA_DIR/uploads */
  uploadsDir?: string;
  vapidPublicKey?: string | null;
  onCalendarSourceChanged?: (userId: string) => void;
}

/** 세션 없이 열 수 있는 API */
const PUBLIC_API = new Set(['/api/invite', '/api/auth-check']);
/** 앱 화면 주소. 세션 없이 오면 /invite로 보낸다. 화면을 추가하면 여기에도 넣는다. */
const APP_ROUTES = ['/', '/calendar', '/gifticons', '/more', '/memo', '/todo', '/shopping', '/new'];

/** 계획서 3.2절: 요청 본문 크기 제한 */
const JSON_MAX = 100 * 1024;
const UPLOAD_MAX = 1.5 * 1024 * 1024;
const isUpload = (c: Context) => c.req.method === 'POST' && c.req.path === '/api/gifticons';

export function createApp(opts: AppOptions) {
  const { db } = opts;
  const isProd = opts.isProd ?? false;
  const now = opts.now ?? Date.now;
  const hub = opts.hub ?? new Hub();
  const log = opts.log ?? new ActivityLog(db, hub, now);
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

  app.onError((err, c) => {
    console.error('[오류]', c.req.method, c.req.path, err instanceof Error ? err.message : err);
    return c.body(null, 500);
  });
  app.notFound((c) => c.body(null, 404));

  // 계획서 3.2절: 상태를 바꾸는 요청은 Origin이 자기 도메인인지 확인하고, 본문은 JSON(업로드만 multipart)만 받는다.
  const jsonLimit = bodyLimit({ maxSize: JSON_MAX, onError: (c) => c.body(null, 413) });
  const uploadLimit = bodyLimit({ maxSize: UPLOAD_MAX, onError: (c) => c.body(null, 413) });
  app.use('/api/*', (async (c, next) => {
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
      const type = c.req.header('content-type') ?? '';
      const length = c.req.header('content-length');
      const hasBody = length !== '0' && (length != null || c.req.header('transfer-encoding') != null || type !== '');
      if (isUpload(c)) {
        if (!type.startsWith('multipart/form-data')) return c.body(null, 415);
      } else if (hasBody && !type.startsWith('application/json')) {
        return c.body(null, 415);
      }
    }
    return (isUpload(c) ? uploadLimit : jsonLimit)(c, next);
  }) as MiddlewareHandler<Env>);

  // 세션 확인. 없으면 본문 없는 401. 이미지(/files/*)도 같다.
  const requireSession: MiddlewareHandler<Env> = async (c, next) => {
    if (PUBLIC_API.has(c.req.path)) return next();
    const token = getCookie(c, cookieName);
    const session = checkSession(db, token, now());
    if (!session) return c.body(null, 401);
    if (session.renewed && token) writeSessionCookie(c, token);
    c.set('userId', session.userId);
    c.set('sessionId', session.sessionId);
    await next();
  };
  app.use('/api/*', requireSession);
  app.use('/files/*', requireSession);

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

  // ── 기능별 라우트 ─────────────────────────────────────
  const deps: Deps = {
    db, hub, now, log,
    uploadsDir: opts.uploadsDir ?? path.resolve('data', 'uploads'),
    vapidPublicKey: opts.vapidPublicKey ?? null,
    onCalendarSourceChanged: opts.onCalendarSourceChanged,
  };
  registerItemRoutes(app, deps);
  registerShoppingRoutes(app, deps);
  registerGifticonRoutes(app, deps);
  registerCalendarRoutes(app, deps);
  registerAccountRoutes(app, deps);

  return app;
}

export { sha256 };
