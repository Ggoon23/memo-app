import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { openDb } from './db/index.ts';
import { env } from './env.ts';

const db = openDb(path.join(env.dataDir, 'app.db'));
const app = createApp({ db, isProd: env.isProd, trustProxy: env.trustProxy });

// 외부에는 Caddy만 노출한다. Node는 로컬에서만 듣는다.
serve({ fetch: app.fetch, port: env.port, hostname: '127.0.0.1' }, (info) => {
  console.log(`서버 시작: http://127.0.0.1:${info.port} (${env.isProd ? '운영' : '개발'})`);
});
