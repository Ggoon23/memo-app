// 화면용 시각 문구. 모두 한국 시간 기준.
import { diffDays, kstDate, todayKST } from '@memo/shared';
import { useEffect, useState } from 'react';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** '08:12' */
export function kstTime(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(11, 16);
}

/** '12월 1일' (올해가 아니면 '2025년 12월 1일') */
export function monthDay(date: string, today = todayKST()): string {
  const [y, m, d] = date.split('-').map(Number);
  const sameYear = today.slice(0, 4) === date.slice(0, 4);
  return sameYear ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
}

/** '방금', '10분 전', '2시간 전', '어제 21:10', '12월 1일' */
export function ago(ms: number, now = Date.now()): string {
  const sec = Math.max(0, Math.floor((now - ms) / 1000));
  const today = todayKST(now);
  const date = kstDate(ms);
  if (sec < 60) return '방금';
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  if (date === today) return `${Math.floor(sec / 3600)}시간 전`;
  if (diffDays(today, date) === 1) return `어제 ${kstTime(ms)}`;
  return monthDay(date, today);
}

/** '오늘 08:12', '어제 21:10', '12월 1일 21:10' */
export function stamp(ms: number, now = Date.now()): string {
  const today = todayKST(now);
  const date = kstDate(ms);
  if (date === today) return `오늘 ${kstTime(ms)}`;
  if (diffDays(today, date) === 1) return `어제 ${kstTime(ms)}`;
  return `${monthDay(date, today)} ${kstTime(ms)}`;
}

/** '2026.12.10까지' */
export function untilLabel(date: string): string {
  return `${date.replace(/-/g, '.')}까지`;
}

/** 오늘 날짜를 1분마다 다시 계산한다(자정이 지나면 D-day가 바뀐다). */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    const onVis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [intervalMs]);
  return now;
}
