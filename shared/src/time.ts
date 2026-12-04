// 계획서 3.4절: 모든 날짜 계산은 Asia/Seoul 기준. 날짜는 'YYYY-MM-DD' 문자열로만 다룬다.
// 한국은 서머타임이 없어 UTC+9 고정이다.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 밀리초 시각을 한국 날짜 문자열로 바꾼다. */
export function kstDate(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 오늘(한국 날짜). */
export function todayKST(now: number = Date.now()): string {
  return kstDate(now);
}

/** 'YYYY-MM-DD'를 날짜 번호(1970-01-01부터의 일수)로 바꾼다. 형식이 틀리면 오류. */
function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`날짜 형식이 아닙니다: ${date}`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(ms).toISOString().slice(0, 10);
  if (back !== date) throw new Error(`없는 날짜입니다: ${date}`);
  return ms / DAY_MS;
}

export function isDateString(value: string): boolean {
  try {
    dayNumber(value);
    return true;
  } catch {
    return false;
  }
}

export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** a - b (일). a가 뒤 날짜면 양수. */
export function diffDays(a: string, b: string): number {
  return dayNumber(a) - dayNumber(b);
}

/** 0=일 ... 6=토 */
export function weekdayIndex(date: string): number {
  return new Date(dayNumber(date) * DAY_MS).getUTCDay();
}

export function weekdayKo(date: string): string {
  return WEEKDAYS[weekdayIndex(date)]!;
}

/** '12/5 (토)' */
export function formatShortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)} (${weekdayKo(date)})`;
}

/** '12월 5일 (토)' */
export function formatLongDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(m)}월 ${Number(d)}일 (${weekdayKo(date)})`;
}

/** 계획서 8.2절: 오늘이 토·일이면 오늘, 아니면 이번 주 토요일. */
export function thisWeekend(today: string): string {
  const w = weekdayIndex(today);
  if (w === 6 || w === 0) return today;
  return addDays(today, 6 - w);
}

/** D-day 숫자. 오늘이면 0, 지났으면 음수. */
export function dday(target: string, today: string): number {
  return diffDays(target, today);
}

/** '오늘', '내일', 'D-3', '지남' */
export function relativeDayLabel(target: string, today: string): string {
  const n = dday(target, today);
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  if (n < 0) return '지남';
  return `D-${n}`;
}

/** 계획서 8.1절: 완료한 날(한국 날짜)로부터 7일이 지나면 보관함으로 간다. */
export const ARCHIVE_AFTER_DAYS = 7;

export function isArchived(doneAt: number | null | undefined, now: number = Date.now()): boolean {
  if (doneAt == null) return false;
  return diffDays(todayKST(now), kstDate(doneAt)) >= ARCHIVE_AFTER_DAYS;
}

/** 이 시각 이전에 완료한 할 일은 보관 대상이다(서버 조회용 경계값, 밀리초). */
export function archiveCutoffMs(now: number = Date.now()): number {
  // 보관 조건: kstDate(doneAt) <= today - 7  ⇔  doneAt < (today - 6)의 한국 시간 0시
  const boundaryDate = addDays(todayKST(now), -(ARCHIVE_AFTER_DAYS - 1));
  return dayNumber(boundaryDate) * DAY_MS - KST_OFFSET_MS;
}
