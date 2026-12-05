import path from 'node:path';
import type { VapidKeys } from './push.ts';

const isProd = process.env.NODE_ENV === 'production';

/** 푸시 키는 /etc/app.env에 둔다(계획서 4.2-10). 셋 중 하나라도 없으면 푸시를 끈다. */
function readVapid(): VapidKeys | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 3000),
  dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
  trustProxy: process.env.TRUST_PROXY === '1',
  vapid: readVapid(),
};
