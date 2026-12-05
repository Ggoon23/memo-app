import path from 'node:path';
import { serve } from '@hono/node-server';
import { ActivityLog } from './activity.ts';
import { createApp } from './app.ts';
import { syncCalendar } from './calendar.ts';
import { openDb } from './db/index.ts';
import { env } from './env.ts';
import { Hub } from './hub.ts';
import { startJobs } from './jobs.ts';
import { Pusher } from './push.ts';
import { ensurePresetBrands } from './seed.ts';

const db = openDb(path.join(env.dataDir, 'app.db'));
ensurePresetBrands(db);
const now = Date.now;
const hub = new Hub();
const log = new ActivityLog(db, hub, now);
const pusher = new Pusher(db, env.vapid);
log.setListener(pusher);
const uploadsDir = path.join(env.dataDir, 'uploads');

const app = createApp({
  db, isProd: env.isProd, trustProxy: env.trustProxy, now, hub, log, uploadsDir,
  vapidPublicKey: env.vapid?.publicKey ?? null,
  onCalendarSourceChanged: (userId) => void syncCalendar({ db, hub, now }, userId).catch(() => {}),
});

startJobs({ db, hub, log, pusher, uploadsDir, now });

// 외부에는 Caddy만 노출한다. Node는 로컬에서만 듣는다.
serve({ fetch: app.fetch, port: env.port, hostname: '127.0.0.1' }, (info) => {
  console.log(`서버 시작: http://127.0.0.1:${info.port} (${env.isProd ? '운영' : '개발'}, 푸시 ${pusher.enabled ? '켜짐' : '꺼짐'})`);
});
