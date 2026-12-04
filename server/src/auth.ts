// 계획서 3.1절: 초대코드와 세션.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { sessions, users } from './db/schema.ts';

// 0·O·1·I·L처럼 헷갈리는 문자를 뺀 31자
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 12;

export const SESSION_MAX_AGE_SEC = 365 * 24 * 60 * 60;
const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

export function generateInviteCode(): string {
  let raw = '';
  for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/** 대문자로 바꾸고 하이픈·공백 등 글자와 숫자가 아닌 것을 뺀다. */
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashInviteCode(code: string): string {
  return sha256(normalizeInviteCode(code));
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** 코드가 맞으면 그 주인의 사용자 id를 돌려준다. */
export function findUserByInviteCode(db: Db, code: string): string | null {
  const normalized = normalizeInviteCode(code);
  if (normalized.length !== CODE_LENGTH) return null;
  const hash = sha256(normalized);
  let found: string | null = null;
  // 사용자는 2명뿐이라 전부 비교한다(비교 시간이 일정하도록 중간에 멈추지 않는다).
  for (const u of db.select({ id: users.id, hash: users.inviteCodeHash }).from(users).all()) {
    if (safeEqualHex(u.hash, hash)) found = u.id;
  }
  return found;
}

export function deviceLabelFromUserAgent(ua: string | undefined): string {
  if (!ua) return '알 수 없는 기기';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh/i.test(ua)) return 'Mac';
  return '기타 기기';
}

/** 세션을 만들고 쿠키에 넣을 토큰 원문을 돌려준다. DB에는 해시만 남는다. */
export function createSession(db: Db, userId: string, userAgent: string | undefined, now: number): string {
  const token = randomBytes(32).toString('base64url');
  db.insert(sessions).values({
    id: randomUUID(),
    userId,
    tokenHash: sha256(token),
    deviceLabel: deviceLabelFromUserAgent(userAgent),
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + SESSION_MAX_AGE_SEC * 1000,
  }).run();
  return token;
}

export interface SessionCheck {
  sessionId: string;
  userId: string;
  /** true면 쿠키를 다시 내려보낸다(하루에 한 번만). */
  renewed: boolean;
}

export function checkSession(db: Db, token: string | undefined, now: number): SessionCheck | null {
  if (!token) return null;
  const row = db.select().from(sessions).where(eq(sessions.tokenHash, sha256(token))).get();
  if (!row) return null;
  if (row.expiresAt <= now) {
    db.delete(sessions).where(eq(sessions.id, row.id)).run();
    return null;
  }
  let renewed = false;
  if (now - row.lastUsedAt > SESSION_RENEW_AFTER_MS) {
    db.update(sessions)
      .set({ lastUsedAt: now, expiresAt: now + SESSION_MAX_AGE_SEC * 1000 })
      .where(eq(sessions.id, row.id))
      .run();
    renewed = true;
  }
  return { sessionId: row.id, userId: row.userId, renewed };
}

/** IP마다 10분에 5회 실패까지. 메모리에만 둔다. */
export class AttemptLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly max = 5,
    private readonly windowMs = 10 * 60 * 1000,
  ) {}

  /** 막혀 있으면 남은 초, 아니면 0 */
  blockedFor(key: string, now: number): number {
    const h = this.hits.get(key);
    if (!h || h.resetAt <= now) return 0;
    return h.count >= this.max ? Math.ceil((h.resetAt - now) / 1000) : 0;
  }

  /** 실패를 기록하고 남은 시도 횟수를 돌려준다. */
  fail(key: string, now: number): number {
    let h = this.hits.get(key);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + this.windowMs };
      this.hits.set(key, h);
    }
    h.count += 1;
    if (this.hits.size > 10_000) this.sweep(now);
    return Math.max(0, this.max - h.count);
  }

  private sweep(now: number) {
    for (const [k, h] of this.hits) if (h.resetAt <= now) this.hits.delete(k);
  }
}
