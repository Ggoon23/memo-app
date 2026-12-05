// 캘린더(계획서 6.2절, 8.5절). 일정은 보고 있는 달만 준다. iCal 주소는 돌려주지 않는다.
import { and, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { addDays, isDateString } from '@memo/shared';
import type { CalendarEventInfo, CalendarSourceStatus } from '@memo/shared';
import { calendarEvents, calendarSources } from '../db/schema.ts';
import { ICAL_PREFIX } from '../calendar.ts';
import { badInput, readJson } from '../ctx.ts';
import type { App, Deps } from '../ctx.ts';

const sourceSchema = z.strictObject({
  icalUrl: z.string().trim().max(1000).refine((u) => u.startsWith(ICAL_PREFIX) && !/\s/.test(u), 'google_ical_only'),
});

/** 'YYYY-MM' → 그 달의 첫날과 마지막 날 */
export function monthRange(month: string): [string, string] | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const first = `${month}-01`;
  if (!isDateString(first)) return null;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return [first, addDays(nextMonth, -1)];
}

export function registerCalendarRoutes(app: App, deps: Deps) {
  const { db, hub, now } = deps;

  app.get('/api/calendar', (c) => {
    const range = monthRange(c.req.query('month') ?? '');
    if (!range) return badInput(c);
    const [first, last] = range;
    // 그 달에 걸치는 일정(여러 날 일정 포함)
    const rows = db.select().from(calendarEvents)
      .where(and(lte(calendarEvents.startDate, last), gte(calendarEvents.endDate, first)))
      .all();
    const out: CalendarEventInfo[] = rows.map((r) => ({
      id: r.id, sourceUserId: r.sourceUserId, title: r.title, startDate: r.startDate, startTime: r.startTime,
      endDate: r.endDate, endTime: r.endTime, allDay: r.allDay,
    }));
    return c.json(out);
  });

  app.get('/api/calendar/source', (c) => {
    const row = db.select().from(calendarSources).where(eq(calendarSources.userId, c.get('userId'))).get();
    const status: CalendarSourceStatus = {
      connected: !!row, lastSyncedAt: row?.lastSyncedAt ?? null, lastError: row?.lastError ?? null,
    };
    return c.json(status);
  });

  app.put('/api/calendar/source', async (c) => {
    const input = await readJson(c, sourceSchema);
    if (!input) return badInput(c, 'google_ical_only');
    const userId = c.get('userId');
    const prev = db.select({ icalUrl: calendarSources.icalUrl }).from(calendarSources).where(eq(calendarSources.userId, userId)).get();
    // 주소가 바뀌면 옛 캘린더의 일정은 바로 지운다(새 주소를 못 읽어도 옛 일정이 남지 않게).
    if (prev && prev.icalUrl !== input.icalUrl) {
      const removed = db.delete(calendarEvents).where(eq(calendarEvents.sourceUserId, userId)).run().changes;
      if (removed > 0) hub.broadcast(['calendar']);
    }
    db.insert(calendarSources).values({ userId, icalUrl: input.icalUrl, lastSyncedAt: null, lastError: null })
      .onConflictDoUpdate({ target: calendarSources.userId, set: { icalUrl: input.icalUrl, lastSyncedAt: null, lastError: null } })
      .run();
    deps.onCalendarSourceChanged?.(userId);
    return c.json({ ok: true, updatedAt: now() });
  });

  app.delete('/api/calendar/source', (c) => {
    const userId = c.get('userId');
    db.transaction(() => {
      db.delete(calendarEvents).where(eq(calendarEvents.sourceUserId, userId)).run();
      db.delete(calendarSources).where(eq(calendarSources.userId, userId)).run();
    });
    hub.broadcast(['calendar']);
    return c.json({ ok: true });
  });
}
