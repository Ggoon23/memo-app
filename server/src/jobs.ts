// Node 안에서 도는 주기 작업(별도 프로세스 없음). 서버가 재시작하면 다음 주기에 다시 돈다.
import { and, eq, gte, isNull, lt, lte } from 'drizzle-orm';
import { addDays, diffDays, todayKST } from '@memo/shared';
import type { ActivityLog } from './activity.ts';
import { syncAllCalendars } from './calendar.ts';
import type { Db } from './db/index.ts';
import { gifticons, notificationLog, sessions, settings, users } from './db/schema.ts';
import type { Hub } from './hub.ts';
import { purgeDeletedBefore } from './purge.ts';
import type { Pusher } from './push.ts';
import { parseDays } from './routes/account.ts';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const KST_OFFSET_MS = 9 * 60 * MIN;

export interface JobDeps {
  db: Db;
  hub: Hub;
  log: ActivityLog;
  pusher: Pusher;
  uploadsDir: string;
  now: () => number;
}

/** 휴지통 30일, 활동 30일, 만료된 세션, 오래된 알림 기록을 지운다(계획서 3.5, 8.6절). */
export function runCleanup(d: JobDeps): void {
  const t = d.now();
  purgeDeletedBefore(d.db, t - 30 * DAY, d.uploadsDir);
  d.log.purgeOlderThan(t - 30 * DAY);
  d.db.delete(sessions).where(lt(sessions.expiresAt, t)).run();
  d.db.delete(notificationLog).where(lt(notificationLog.sentOn, addDays(todayKST(t), -60))).run();
}

/**
 * 기프티콘 만료 알림(계획서 8.7절). 한국 시간 오전 10시대에만 보낸다(재시작 대비로 11시대까지).
 * notification_log에 먼저 적고 보내므로 같은 알림이 두 번 가지 않는다.
 */
export async function runGifticonExpiry(d: JobDeps): Promise<number> {
  const t = d.now();
  const hour = new Date(t + KST_OFFSET_MS).getUTCHours();
  if (hour < 10 || hour >= 12 || !d.pusher.enabled) return 0;
  const today = todayKST(t);
  const people = d.db.select({ id: users.id, days: settings.notifyGifticonDays }).from(users).leftJoin(settings, eq(settings.userId, users.id)).all();
  let total = 0;
  for (const p of people) {
    const days = parseDays(p.days ?? '7,3,1');
    if (days.length === 0) continue;
    const rows = d.db.select().from(gifticons)
      .where(and(isNull(gifticons.deletedAt), isNull(gifticons.usedAt), gte(gifticons.expiresOn, today), lte(gifticons.expiresOn, addDays(today, Math.max(...days)))))
      .all();
    const due: { id: string; name: string; left: number }[] = [];
    for (const g of rows) {
      const left = diffDays(g.expiresOn, today);
      if (!days.includes(left)) continue;
      const r = d.db.insert(notificationLog).values({ kind: `gifticon_d${left}`, refId: g.id, userId: p.id, sentOn: today }).onConflictDoNothing().run();
      if (r.changes > 0) due.push({ id: g.id, name: g.brand ? `${g.brand} ${g.name}` : g.name, left });
    }
    if (due.length === 0) continue;
    due.sort((a, b) => a.left - b.left);
    const label = (left: number) => (left === 0 ? '오늘까지' : `D-${left}`);
    const body = due.length === 1
      ? `${due[0]!.name} · ${label(due[0]!.left)}`
      : `${due[0]!.name} · ${label(due[0]!.left)} 외 ${due.length - 1}개`;
    const sent = await d.pusher.sendToUser(p.id, { title: '기프티콘 만료가 다가와요', body, url: '/gifticons', tag: 'gifticon-expiry' });
    if (sent === 0) {
      // 한 기기에도 못 보냈으면 기록을 지워 다음 주기(12시 전까지)에 다시 보낸다.
      for (const g of due) {
        d.db.delete(notificationLog).where(and(eq(notificationLog.kind, `gifticon_d${g.left}`), eq(notificationLog.refId, g.id), eq(notificationLog.userId, p.id))).run();
      }
      continue;
    }
    total += due.length;
  }
  return total;
}

/** 주기 작업을 시작한다. 멈추는 함수를 돌려준다. */
export function startJobs(d: JobDeps): () => void {
  const timers: ReturnType<typeof setInterval>[] = [];
  const every = (ms: number, fn: () => unknown, firstDelay = ms) => {
    const run = () => {
      try {
        void Promise.resolve(fn()).catch((e: unknown) => console.error('[작업 오류]', e instanceof Error ? e.message : e));
      } catch (e) {
        console.error('[작업 오류]', e instanceof Error ? e.message : e);
      }
    };
    const first = setTimeout(() => {
      run();
      const iv = setInterval(run, ms);
      iv.unref?.();
      timers.push(iv);
    }, firstDelay);
    first.unref?.();
    timers.push(first);
  };
  every(6 * 60 * MIN, () => runCleanup(d), 30 * 1000);
  every(15 * MIN, () => syncAllCalendars({ db: d.db, hub: d.hub, now: d.now }), 60 * 1000);
  every(10 * MIN, () => runGifticonExpiry(d), 2 * MIN);
  return () => {
    for (const t of timers) clearTimeout(t);
    d.pusher.stop();
  };
}
