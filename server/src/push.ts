// 계획서 8.7절: 웹 푸시(VAPID). 상대 활동은 2분 모아 한 건으로 보낸다. 본문은 짧게 한다.
import { and, eq, inArray, ne } from 'drizzle-orm';
import * as webpush from 'web-push';
import { activitySentence } from '@memo/shared';
import type { ActivityListener } from './activity.ts';
import type { Db } from './db/index.ts';
import { activity, pushSubscriptions, settings, users } from './db/schema.ts';

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushPayload {
  title: string;
  body: string;
  /** 알림을 누르면 열 화면 */
  url: string;
  /** 같은 tag의 알림은 기기에서 하나로 바뀐다 */
  tag?: string;
}

export type SendFn = (sub: { endpoint: string; p256dh: string; auth: string }, payload: string) => Promise<void>;

const ACTIVITY_DELAY_MS = 2 * 60 * 1000;
const BODY_MAX = 120;

export class Pusher implements ActivityListener {
  private readonly pending = new Map<string, { timer: ReturnType<typeof setTimeout>; ids: Set<string> }>();
  private readonly send: SendFn | null;
  private readonly delayMs: number;

  constructor(
    private readonly db: Db,
    keys: VapidKeys | null,
    opts: { send?: SendFn; delayMs?: number } = {},
  ) {
    this.delayMs = opts.delayMs ?? ACTIVITY_DELAY_MS;
    if (opts.send) this.send = opts.send;
    else if (keys) {
      const vapidDetails = { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey };
      this.send = async (sub, payload) => {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
          vapidDetails, TTL: 24 * 60 * 60, urgency: 'normal',
        });
      };
    } else this.send = null;
  }

  get enabled(): boolean {
    return this.send != null;
  }

  // ── 상대 활동: 2분 모았다가 한 건 ──
  recorded(actorId: string, activityId: string): void {
    if (!this.send) return;
    const others = this.db
      .select({ id: users.id, notify: settings.notifyActivity })
      .from(users)
      .leftJoin(settings, eq(settings.userId, users.id))
      .where(ne(users.id, actorId))
      .all();
    for (const u of others) {
      if (u.notify === false) continue;
      const entry = this.pending.get(u.id);
      if (entry) {
        entry.ids.add(activityId);
        continue;
      }
      const timer = setTimeout(() => void this.flushActivity(u.id).catch(() => {}), this.delayMs);
      timer.unref?.();
      this.pending.set(u.id, { timer, ids: new Set([activityId]) });
    }
  }

  cancelled(activityId: string): void {
    for (const [userId, entry] of this.pending) {
      entry.ids.delete(activityId);
      if (entry.ids.size === 0) {
        clearTimeout(entry.timer);
        this.pending.delete(userId);
      }
    }
  }

  async flushActivity(userId: string): Promise<void> {
    const entry = this.pending.get(userId);
    this.pending.delete(userId);
    if (!entry || entry.ids.size === 0) return;
    // 기다리는 동안 되돌려진 기록은 이미 지워졌으므로 남은 것만 보낸다.
    const rows = this.db.select().from(activity).where(inArray(activity.id, [...entry.ids])).all()
      .sort((a, b) => a.createdAt - b.createdAt);
    if (rows.length === 0) return;
    const names = new Map(this.db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
    const first = activitySentence(names.get(rows[0]!.actorId) ?? '상대', rows[0]!);
    const body = rows.length === 1 ? first : `${first} 외 ${rows.length - 1}건`;
    await this.sendToUser(userId, { title: 'TYMO', body, url: '/more/activity', tag: 'activity' });
  }

  /** 그 사람의 모든 기기로 보낸다. 없어진 구독(404, 410)은 지운다. */
  async sendToUser(userId: string, payload: PushPayload): Promise<number> {
    if (!this.send) return 0;
    const body = JSON.stringify({ ...payload, body: payload.body.length > BODY_MAX ? `${payload.body.slice(0, BODY_MAX - 1)}…` : payload.body });
    const subs = this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).all();
    let sent = 0;
    for (const s of subs) {
      try {
        await this.send(s, body);
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          this.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.id, s.id), eq(pushSubscriptions.userId, userId))).run();
        }
      }
    }
    return sent;
  }

  stop() {
    for (const e of this.pending.values()) clearTimeout(e.timer);
    this.pending.clear();
  }
}
