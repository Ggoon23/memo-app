import { beforeEach, describe, expect, it } from 'vitest';
import type { SyncResponse } from '@memo/shared';
import { createApp } from './app.ts';
import { normalizeInviteCode } from './auth.ts';
import { openDb } from './db/index.ts';
import { Hub } from './hub.ts';
import { seed } from './seed.ts';

const ORIGIN = 'http://localhost';

function setup() {
  const db = openDb(':memory:');
  const created = seed(db, [{ name: '가', color: '#E8735A' }, { name: '나', color: '#3B7FA8' }]);
  let clock = Date.parse('2026-12-04T03:00:00Z');
  const hub = new Hub();
  const app = createApp({ db, now: () => clock, hub });
  const post = (path: string, body: unknown, cookie?: string, method = 'POST') =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', origin: ORIGIN, host: 'localhost', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const get = (path: string, cookie?: string, headers: Record<string, string> = {}) =>
    app.request(path, { headers: { ...(cookie ? { cookie } : {}), ...headers } });
  const login = async (code: string) => {
    const res = await post('/api/invite', { code });
    return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  return { app, db, created, post, get, login, hub, tick: (ms: number) => { clock += ms; } };
}

describe('초대코드와 세션', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => { s = setup(); });

  it('세션이 없으면 본문 없는 401', async () => {
    const res = await s.get('/api/me');
    expect(res.status).toBe(401);
    expect(await res.text()).toBe('');
  });

  it('틀린 코드는 남은 시도 횟수를 알려주고, 5번 틀리면 막힌다', async () => {
    for (let i = 4; i >= 1; i--) {
      const res = await s.post('/api/invite', { code: 'AAAA-AAAA-AAAA' });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'invalid_code', remaining: i });
    }
    const last = await s.post('/api/invite', { code: 'AAAA-AAAA-AAAA' });
    expect(last.status).toBe(429);
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0);
    // 막힌 동안에는 맞는 코드도 받지 않는다.
    expect((await s.post('/api/invite', { code: s.created[0]!.code })).status).toBe(429);
    s.tick(10 * 60 * 1000 + 1);
    expect((await s.post('/api/invite', { code: s.created[0]!.code })).status).toBe(200);
  });

  it('맞는 코드는 소문자·하이픈 없이 넣어도 들어가고, 코드의 주인으로 로그인된다', async () => {
    const cookie = await s.login(normalizeInviteCode(s.created[1]!.code).toLowerCase());
    expect(cookie).toMatch(/^sid=/);
    const me = await (await s.get('/api/me', cookie)).json();
    expect(me.me.name).toBe('나');
    expect(me.partner.name).toBe('가');
    expect(me.hasUnreadActivity).toBe(false);
  });

  it('쿠키는 하루에 한 번만 다시 내려보낸다', async () => {
    const cookie = await s.login(s.created[0]!.code);
    expect((await s.get('/api/me', cookie)).headers.get('set-cookie')).toBeNull();
    s.tick(25 * 60 * 60 * 1000);
    expect((await s.get('/api/me', cookie)).headers.get('set-cookie')).toContain('sid=');
    expect((await s.get('/api/me', cookie)).headers.get('set-cookie')).toBeNull();
  });

  it('로그아웃하면 그 쿠키는 더 쓸 수 없다', async () => {
    const cookie = await s.login(s.created[0]!.code);
    expect((await s.post('/api/logout', {}, cookie)).status).toBe(200);
    expect((await s.get('/api/me', cookie)).status).toBe(401);
  });

  it('다른 사이트에서 온 변경 요청은 거절한다', async () => {
    const cookie = await s.login(s.created[0]!.code);
    const res = await s.app.request('/api/logout', {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'localhost', cookie },
    });
    expect(res.status).toBe(403);
  });

  it('auth-check: 세션 없으면 앱 주소는 /invite로, 앱 파일은 401, 그 외는 404', async () => {
    const check = (uri: string, cookie?: string) => s.get('/api/auth-check', cookie, { 'x-forwarded-uri': uri });
    const root = await check('/');
    expect(root.status).toBe(302);
    expect(root.headers.get('location')).toBe('/invite');
    expect((await check('/assets/index-abc.js')).status).toBe(401);
    expect((await check('/wp-login.php')).status).toBe(404);
    const cookie = await s.login(s.created[0]!.code);
    expect((await check('/assets/index-abc.js', cookie)).status).toBe(204);
  });
});

describe('항목과 동기화', () => {
  it('만들고, 변경분만 받고, 삭제가 전달된다', async () => {
    const s = setup();
    const cookie = await s.login(s.created[0]!.code);
    const sync = async (cursor?: number) =>
      (await (await s.get(`/api/sync${cursor == null ? '' : `?cursor=${cursor}`}`, cookie)).json()) as SyncResponse;

    const created = await s.post('/api/items', { id: 'todo-0001', type: 'todo', title: '가스비 납부', dueDate: '2026-12-05' }, cookie);
    expect(created.status).toBe(201);
    // 같은 id로 다시 보내도 오류 없이 같은 행
    expect((await s.post('/api/items', { id: 'todo-0001', type: 'todo', title: '중복' }, cookie)).status).toBe(200);
    await s.post('/api/items', { id: 'note-0001', type: 'note', title: '메모', body: '가'.repeat(500) }, cookie);

    s.tick(1000);
    const full = await sync();
    expect(full.full).toBe(true);
    expect(full.items.map((i) => i.id).sort()).toEqual(['note-0001', 'todo-0001']);
    const note = full.items.find((i) => i.id === 'note-0001')!;
    expect(note.bodyPreview).toHaveLength(200);
    expect(full.items.find((i) => i.id === 'todo-0001')!.title).toBe('가스비 납부');

    s.tick(1000);
    expect((await sync(full.cursor)).items).toHaveLength(0);

    s.tick(1000);
    await s.post('/api/items/todo-0001', { done: true }, cookie, 'PATCH');
    // 동기화와 같은 밀리초에 생긴 변경도 다음 변경분에 다시 실린다(놓치지 않는 쪽을 택함).
    expect((await sync((await sync(full.cursor)).cursor)).items).toHaveLength(1);
    s.tick(1000);
    const delta = await sync(full.cursor);
    expect(delta.full).toBe(false);
    expect(delta.items).toHaveLength(1);
    expect(delta.items[0]!.done).toBe(true);
    expect(delta.items[0]!.doneAt).not.toBeNull();

    s.tick(1000);
    const del = await s.app.request('/api/items/note-0001', {
      method: 'DELETE', headers: { origin: ORIGIN, host: 'localhost', cookie },
    });
    expect(del.status).toBe(200);
    const afterDelete = await sync(delta.cursor);
    expect(afterDelete.removed.items).toEqual(['note-0001']);
    expect(afterDelete.items).toHaveLength(0);
  });

  it('완료하고 7일이 지난 할 일은 전체 동기화에서 빠지고 개수로만 잡힌다', async () => {
    const s = setup();
    const cookie = await s.login(s.created[0]!.code);
    await s.post('/api/items', { id: 'todo-0002', type: 'todo', title: '오래된 일' }, cookie);
    await s.post('/api/items/todo-0002', { done: true }, cookie, 'PATCH');
    s.tick(8 * 24 * 60 * 60 * 1000);
    const full = (await (await s.get('/api/sync', cookie)).json()) as SyncResponse;
    expect(full.items).toHaveLength(0);
    expect(full.counts.archivedTodos).toBe(1);
  });

  it('잘못된 입력은 400', async () => {
    const s = setup();
    const cookie = await s.login(s.created[0]!.code);
    expect((await s.post('/api/items', { id: 'todo-0003', type: 'todo', title: '' }, cookie)).status).toBe(400);
    expect((await s.post('/api/items', { id: 'todo-0004', type: 'todo', title: '가', dueDate: '2026-02-30' }, cookie)).status).toBe(400);
    expect((await s.post('/api/items', { id: 'shop-0001', type: 'shopping', title: '우유' }, cookie)).status).toBe(400);
  });

  it('변경 신호는 변경을 만든 연결에는 가지 않는다', async () => {
    const s = setup();
    const cookie = await s.login(s.created[0]!.code);
    const got: Record<string, string[]> = { mine: [], other: [] };
    s.hub.add('mine', 'u1', (d) => got.mine!.push(d));
    s.hub.add('other', 'u2', (d) => got.other!.push(d));
    await s.app.request('/api/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, host: 'localhost', cookie, 'x-conn-id': 'mine' },
      body: JSON.stringify({ id: 'todo-0005', type: 'todo', title: '신호 확인' }),
    });
    expect(got.mine).toEqual([]);
    // 상대에게는 목록 신호와 활동(빨간 점) 신호가 간다.
    expect(got.other).toEqual(['{"t":["items"]}', '{"t":["activity"]}']);
  });
});
