// 계획서 8.5절: 구글 캘린더 iCal 동기화. 반복 일정과 예외를 펼치고 한국 시간으로 바꿔 저장한다.
// iCal 주소는 비밀 값이다. 오류 문구와 로그에 주소를 넣지 않는다.
import { createHash } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import ICAL from 'ical.js';
import { addDays, kstDate, todayKST } from '@memo/shared';
import type { Db } from './db/index.ts';
import { calendarEvents, calendarSources } from './db/schema.ts';
import type { Hub } from './hub.ts';

export const ICAL_PREFIX = 'https://calendar.google.com/calendar/ical/';
const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 5 * 1024 * 1024;
/** 반복 일정 하나에서 범위 안에 담을 최대 개수 */
const MAX_OCCURRENCES = 1000;
/** 반복 일정 하나에서 넘겨 볼 최대 회차(무한 반복 방지). 매일 반복이면 약 80년치. */
const MAX_STEPS = 30_000;

export interface ParsedEvent {
  uid: string;
  title: string;
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  allDay: boolean;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function hhmm(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(11, 16);
}

/** ICAL.Time → 밀리초(UTC). 시간대가 없는(floating) 값은 한국 시간으로 본다. */
function toMs(t: ICAL.Time): number {
  const zone = t.zone;
  if (!zone || zone.tzid === 'floating') {
    return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - KST_OFFSET_MS;
  }
  return t.toUnixTime() * 1000;
}

function dateOf(t: ICAL.Time): string {
  return `${String(t.year).padStart(4, '0')}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
}

function toEvent(uid: string, title: string, start: ICAL.Time, end: ICAL.Time | null): ParsedEvent {
  if (start.isDate) {
    const startDate = dateOf(start);
    // 종일 일정의 DTEND는 다음 날(포함하지 않음)이다.
    const endDate = end && end.isDate ? addDays(dateOf(end), -1) : startDate;
    return { uid, title, startDate, startTime: null, endDate: endDate < startDate ? startDate : endDate, endTime: null, allDay: true };
  }
  const s = toMs(start);
  let e = end ? toMs(end) : s;
  // 정확히 자정에 끝나는 일정은 전날 23:59로 본다(다음 날 칸에 한 번 더 나오지 않게).
  if (e > s && (e + KST_OFFSET_MS) % (24 * 60 * 60 * 1000) === 0) e -= 60 * 1000;
  return { uid, title, startDate: kstDate(s), startTime: hhmm(s), endDate: kstDate(Math.max(s, e)), endTime: hhmm(Math.max(s, e)), allDay: false };
}

/** iCal 글을 읽어 [from, to] 날짜 범위에 걸치는 일정을 돌려준다. 순수 함수(시각은 인자로 받는다). */
export function parseIcs(text: string, from: string, to: string): ParsedEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const vtz of root.getAllSubcomponents('vtimezone')) {
    const tz = new ICAL.Timezone(vtz);
    if (tz.tzid && !ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz);
  }
  const vevents = root.getAllSubcomponents('vevent');
  const exceptions = new Map<string, ICAL.Component[]>();
  const masters: ICAL.Component[] = [];
  for (const v of vevents) {
    if (v.hasProperty('recurrence-id')) {
      const uid = String(v.getFirstPropertyValue('uid') ?? '');
      exceptions.set(uid, [...(exceptions.get(uid) ?? []), v]);
    } else {
      masters.push(v);
    }
  }
  const out: ParsedEvent[] = [];
  const inRange = (e: ParsedEvent) => e.endDate >= from && e.startDate <= to;
  const cancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';
  const masterUids = new Set<string>();

  for (const m of masters) {
    if (cancelled(m)) continue;
    const ev = new ICAL.Event(m);
    const uid = ev.uid || '';
    masterUids.add(uid);
    for (const ex of exceptions.get(uid) ?? []) ev.relateException(ex);
    if (!ev.isRecurring()) {
      const e = toEvent(uid, ev.summary || '(제목 없음)', ev.startDate, ev.endDate);
      if (inRange(e)) out.push(e);
      continue;
    }
    const it = ev.iterator();
    const hasExceptions = (exceptions.get(uid) ?? []).length > 0;
    // 끝과 건너뛰기는 원래 회차 날짜로 판단한다(옮겨진 예외 하나 때문에 전체가 빠지지 않게). 시간대 차이만큼 여유를 둔다.
    const stopAfter = addDays(to, 2);
    const skipBefore = addDays(from, -62);
    let kept = 0;
    for (let i = 0; i < MAX_STEPS && kept < MAX_OCCURRENCES; i++) {
      const next = it.next();
      if (!next) break;
      const day = dateOf(next);
      if (day > stopAfter) break;
      // 범위보다 한참 앞선 회차는 자세히 보지 않고 넘긴다(예외가 있으면 범위 안으로 옮겨졌을 수 있어 본다).
      if (!hasExceptions && day < skipBefore) continue;
      const d = ev.getOccurrenceDetails(next);
      if (cancelled(d.item.component)) continue;
      const e = toEvent(uid, d.item.summary || '(제목 없음)', d.startDate, d.endDate);
      if (inRange(e)) {
        out.push(e);
        kept++;
      }
    }
  }
  // 원래 일정이 없는 예외(드묾)는 단독 일정으로 본다.
  for (const [uid, list] of exceptions) {
    if (masterUids.has(uid)) continue;
    for (const ex of list) {
      if (cancelled(ex)) continue;
      const ev = new ICAL.Event(ex);
      const e = toEvent(uid, ev.summary || '(제목 없음)', ev.startDate, ev.endDate);
      if (inRange(e)) out.push(e);
    }
  }
  return out.sort((a, b) => (a.startDate + (a.startTime ?? '')).localeCompare(b.startDate + (b.startTime ?? '')));
}

function eventId(userId: string, e: ParsedEvent): string {
  return createHash('sha256').update(`${userId}\n${e.uid}\n${e.startDate}\n${e.startTime ?? ''}`).digest('base64url').slice(0, 24);
}

async function fetchIcs(url: string): Promise<string> {
  // 다른 곳으로 넘기는 응답은 따라가지 않는다(서버가 임의의 주소를 읽지 않게).
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (res.status !== 200 || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error('too_large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface CalendarSyncOptions {
  db: Db;
  hub: Hub;
  now: () => number;
  /** 테스트에서 바꿔 끼운다 */
  fetchIcs?: (url: string) => Promise<string>;
}

/** 한 사람의 캘린더를 읽어 덮어쓴다. 내용이 달라졌으면 true. */
export async function syncCalendar(opts: CalendarSyncOptions, userId: string): Promise<boolean> {
  const { db, now } = opts;
  const source = db.select().from(calendarSources).where(eq(calendarSources.userId, userId)).get();
  if (!source) return false;
  const today = todayKST(now());
  let events: ParsedEvent[];
  try {
    const text = await (opts.fetchIcs ?? fetchIcs)(source.icalUrl);
    events = parseIcs(text, addDays(today, -31), addDays(today, 366));
  } catch (e) {
    const reason = e instanceof Error && e.message.startsWith('HTTP ')
      ? `주소를 읽지 못했어요 (${e.message}). 구글 캘린더에서 주소를 다시 확인해 주세요.`
      : e instanceof Error && e.message === 'too_large'
        ? '캘린더가 너무 커서 읽지 못했어요.'
        : '캘린더를 읽지 못했어요. 잠시 뒤 다시 시도해요.';
    db.update(calendarSources).set({ lastError: reason })
      .where(and(eq(calendarSources.userId, userId), eq(calendarSources.icalUrl, source.icalUrl))).run();
    return false;
  }

  const rows = events.map((e) => ({ id: eventId(userId, e), sourceUserId: userId, ...e }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const next = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const prev = db.select().from(calendarEvents).where(eq(calendarEvents.sourceUserId, userId)).orderBy(asc(calendarEvents.id)).all();
  // 열 순서가 달라도 같은 값이면 같게 본다.
  const sig = (r: { id: string; title: string; startDate: string; startTime: string | null; endDate: string; endTime: string | null; allDay: boolean | number }) =>
    [r.id, r.title, r.startDate, r.startTime ?? '', r.endDate, r.endTime ?? '', r.allDay ? 1 : 0].join('');
  const same = prev.length === next.length && prev.every((r, i) => sig(r) === sig(next[i]!));

  // 읽는 동안 연결을 끊었거나 주소를 바꿨으면 이 결과는 버린다.
  const current = db.select({ icalUrl: calendarSources.icalUrl }).from(calendarSources).where(eq(calendarSources.userId, userId)).get();
  if (!current || current.icalUrl !== source.icalUrl) return false;
  db.transaction(() => {
    if (!same) {
      db.delete(calendarEvents).where(eq(calendarEvents.sourceUserId, userId)).run();
      for (let i = 0; i < next.length; i += 200) db.insert(calendarEvents).values(next.slice(i, i + 200)).run();
    }
    db.update(calendarSources).set({ lastSyncedAt: now(), lastError: null }).where(eq(calendarSources.userId, userId)).run();
  });
  // 실제로 달라졌을 때만 신호를 보낸다(계획서 8.5절).
  if (!same) opts.hub.broadcast(['calendar']);
  return !same;
}

export async function syncAllCalendars(opts: CalendarSyncOptions): Promise<void> {
  const users = opts.db.select({ userId: calendarSources.userId }).from(calendarSources).all();
  for (const u of users) await syncCalendar(opts, u.userId).catch(() => {});
}
