// 라우트 파일들이 같이 쓰는 것. app.ts가 만들어 각 register 함수에 넘긴다.
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { isDateString, isHttpUrl } from '@memo/shared';
import type { ActivityLog } from './activity.ts';
import type { Db } from './db/index.ts';
import type { Hub } from './hub.ts';

export type Env = { Variables: { userId: string; sessionId: string } };
export type App = Hono<Env>;
export type Ctx = Context<Env>;

export interface Deps {
  db: Db;
  hub: Hub;
  now: () => number;
  log: ActivityLog;
  /** 기프티콘 이미지가 들어가는 폴더 */
  uploadsDir: string;
  /** 캘린더 주소가 바뀌었을 때 바로 한 번 동기화한다 */
  onCalendarSourceChanged?: (userId: string) => void;
  /** 푸시 공개 키(없으면 null) */
  vapidPublicKey: string | null;
}

export const PAGE_SIZE = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const dateString = z.string().refine(isDateString, '날짜 형식이 아닙니다');
export const idString = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);
export const httpUrl = z.string().trim().max(2000).refine(isHttpUrl, 'http 또는 https 주소만 받습니다');

/** 변경을 만든 SSE 연결. 그 연결에는 신호를 보내지 않는다(계획서 5.2절 15번). */
export const connIdOf = (c: Ctx): string | null => c.req.header('x-conn-id') ?? null;

/** JSON 본문을 읽어 검증한다. 틀리면 null. */
export async function readJson<T>(c: Ctx, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export const badInput = (c: Ctx, error = 'invalid_input') => c.json({ error }, 400);

/** ?before= 값. 없거나 틀리면 null. */
export function beforeParam(c: Ctx): number | null {
  const raw = c.req.query('before');
  return raw && /^\d{1,16}$/.test(raw) ? Number(raw) : null;
}
