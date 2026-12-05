// 2~6단계 서버 기능. 두 사람이 로그인한 상태에서 실제 요청 흐름대로 확인한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActivityRow, ItemDetail, MeResponse, Page, PastListsPage, SyncGifticon, SyncItem, SyncResponse, TrashRow } from '@memo/shared';
import { ActivityLog } from './activity.ts';
import { createApp } from './app.ts';
import { parseIcs, syncCalendar } from './calendar.ts';
import { openDb } from './db/index.ts';
import { calendarSources } from './db/schema.ts';
import { Hub } from './hub.ts';
import { runCleanup, runGifticonExpiry } from './jobs.ts';
import { Pusher } from './push.ts';
import { seed } from './seed.ts';

const ORIGIN = 'http://localhost';
const DAY = 24 * 60 * 60 * 1000;
let n = 0;
const uid = (p = 'id') => `${p}-${(++n).toString().padStart(6, '0')}-test`;

/** 가장 작은 JPEG 모양(시작 FF D8 FF, 끝 FF D9) */
const jpeg = (size = 64) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  b.set([0xff, 0xd9], size - 2);
  return b;
};

function setup() {
  const db = openDb(':memory:');
  const [a, b] = seed(db, [{ name: '가', color: '#3B7FA8' }, { name: '나', color: '#E8735A' }]);
  let clock = Date.parse('2026-12-04T03:00:00Z'); // 한국 12/4 12시
  const now = () => clock;
  const hub = new Hub();
  const log = new ActivityLog(db, hub, now);
  const sent: { endpoint: string; payload: { title: string; body: string } }[] = [];
  const pusher = new Pusher(db, null, { send: async (s, p) => void sent.push({ endpoint: s.endpoint, payload: JSON.parse(p) }), delayMs: 60 * 60 * 1000 });
  log.setListener(pusher);
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-up-'));
  const app = createApp({ db, now, hub, log, uploadsDir });

  const req = (method: string, p: string, cookie: string, body?: unknown) =>
    app.request(p, {
      method,
      headers: { origin: ORIGIN, host: 'localhost', cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async <T>(res: Response | Promise<Response>): Promise<T> => {
    const r = await res;
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return (await r.json()) as T;
  };
  const login = async (code: string) => {
    const res = await app.request('/api/invite', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, host: 'localhost' }, body: JSON.stringify({ code }),
    });
    return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  return {
    app, db, a: a!, b: b!, hub, log, pusher, sent, uploadsDir, req, json, login,
    tick: (ms: number) => { clock += ms; },
    now,
  };
}

describe('할 일: 후보, 체크, 확정, 보관함', () => {
  let s: ReturnType<typeof setup>;
  let A: string;
  let B: string;
  beforeEach(async () => {
    s = setup();
    A = await s.login(s.a.code);
    B = await s.login(s.b.code);
  });
  afterEach(() => fs.rmSync(s.uploadsDir, { recursive: true, force: true }));

  it('후보 2개 이상과 함께 만들고, 둘 다 고른 후보를 확정한다', async () => {
    const todoId = uid('todo');
    const c1 = uid('c');
    const c2 = uid('c');
    // 후보가 1개면 저장하지 않는다.
    expect((await s.req('POST', '/api/items', A, { id: todoId, type: 'todo', title: '여행 날짜', candidates: [{ id: c1, kind: 'date', dateValue: '2026-12-12' }] })).status).toBe(400);
    // 종류를 섞으면 저장하지 않는다.
    expect((await s.req('POST', '/api/items', A, {
      id: todoId, type: 'todo', title: '여행 날짜',
      candidates: [{ id: c1, kind: 'date', dateValue: '2026-12-12' }, { id: c2, kind: 'text', label: '가평' }],
    })).status).toBe(400);
    const created = await s.req('POST', '/api/items', A, {
      id: todoId, type: 'todo', title: '여행 날짜', body: '숙소 https://naver.me/x',
      candidates: [{ id: c1, kind: 'date', dateValue: '2026-12-12' }, { id: c2, kind: 'date', dateValue: '2026-12-19', linkUrl: 'https://naver.me/abc', note: '연차' }],
    });
    expect(created.status).toBe(201);
    expect(Object.keys(await created.json())).toEqual(['id', 'updatedAt']);

    // 목록에는 본문 대신 표시와 후보 수만 간다.
    const sync = await s.json<SyncResponse>(s.req('GET', '/api/sync', B));
    const row = sync.items.find((i) => i.id === todoId)!;
    expect(row).toMatchObject({ hasBody: true, candidateCount: 2, chosenLabel: null, bodyPreview: null });

    await s.json(s.req('PUT', `/api/items/${todoId}/candidate-checks`, A, { candidateIds: [c1, c2] }));
    s.tick(1000);
    await s.json(s.req('PUT', `/api/items/${todoId}/candidate-checks`, B, { candidateIds: [c1] }));
    const detail = await s.json<ItemDetail>(s.req('GET', `/api/items/${todoId}`, B));
    expect(detail.body).toBe('숙소 https://naver.me/x');
    expect(detail.candidates.map((c) => c.label)).toEqual(['12월 12일 (토)', '12월 19일 (토)']);
    expect(detail.candidates[0]!.checkedBy).toEqual([s.a.id, s.b.id]);
    expect(detail.candidates[1]!.checkedBy).toEqual([s.a.id]);
    expect(detail.candidates[1]).toMatchObject({ linkUrl: 'https://naver.me/abc', note: '연차' });

    // 체크를 다시 보내도 처음 체크한 순서가 유지된다.
    await s.json(s.req('PUT', `/api/items/${todoId}/candidate-checks`, A, { candidateIds: [c1] }));
    const again = await s.json<ItemDetail>(s.req('GET', `/api/items/${todoId}`, A));
    expect(again.candidates[0]!.checkedBy).toEqual([s.a.id, s.b.id]);
    expect(again.candidates[1]!.checkedBy).toEqual([]);

    // 다른 할 일의 후보로는 확정할 수 없다.
    expect((await s.req('PATCH', `/api/items/${todoId}`, A, { chosenCandidateId: 'nope-0000' })).status).toBe(400);
    await s.json(s.req('PATCH', `/api/items/${todoId}`, A, { chosenCandidateId: c1, dueDate: '2026-12-12' }));
    const after = await s.json<SyncResponse>(s.req('GET', `/api/sync?cursor=${sync.cursor}`, B));
    expect(after.items.find((i) => i.id === todoId)).toMatchObject({ chosenLabel: '12월 12일 (토)', dueDate: '2026-12-12' });

    // 확정된 후보를 지우면 확정도 풀린다.
    await s.json(s.req('DELETE', `/api/candidates/${c1}`, A));
    const d2 = await s.json<ItemDetail>(s.req('GET', `/api/items/${todoId}`, A));
    expect(d2.chosenCandidateId).toBeNull();
    expect(d2.candidates).toHaveLength(1);
  });

  it('후보 추가는 종류를 지키고, 날짜 후보의 이름은 날짜로 만든다', async () => {
    const todoId = uid('todo');
    await s.json(s.req('POST', '/api/items', A, { id: todoId, type: 'todo', title: '저녁' }));
    const c1 = uid('c');
    expect((await s.req('POST', `/api/items/${todoId}/candidates`, A, { id: c1, kind: 'text', label: '파스타', linkUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await s.req('POST', `/api/items/${todoId}/candidates`, A, { id: c1, kind: 'text', label: '파스타' })).status).toBe(201);
    // 같은 id로 다시 보내면 오류 없이 기존 것을 돌려준다.
    expect((await s.req('POST', `/api/items/${todoId}/candidates`, A, { id: c1, kind: 'text', label: '파스타' })).status).toBe(200);
    expect((await s.req('POST', `/api/items/${todoId}/candidates`, A, { id: uid('c'), kind: 'date', dateValue: '2026-12-25' })).status).toBe(400);
  });

  it('완료한 지 7일(한국 날짜)이 지나면 목록에서 빠지고 보관함에서 30개씩 받는다', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 32; i++) {
      const id = uid('todo');
      ids.push(id);
      await s.json(s.req('POST', '/api/items', A, { id, type: 'todo', title: `할 일 ${i}` }));
      await s.json(s.req('PATCH', `/api/items/${id}`, A, { done: true }));
      s.tick(1000);
    }
    s.tick(7 * DAY);
    const sync = await s.json<SyncResponse>(s.req('GET', '/api/sync', A));
    expect(sync.items.filter((i) => i.type === 'todo')).toHaveLength(0);
    expect(sync.counts.archivedTodos).toBe(32);
    const p1 = await s.json<Page<SyncItem>>(s.req('GET', '/api/items/archive', A));
    expect(p1.rows).toHaveLength(30);
    expect(p1.rows[0]!.id).toBe(ids[31]); // 최신순
    const p2 = await s.json<Page<SyncItem>>(s.req('GET', `/api/items/archive?before=${p1.nextBefore}`, A));
    expect(p2.rows.map((r) => r.id)).toEqual([ids[1], ids[0]]);
    // 체크를 풀면 목록으로 돌아온다.
    await s.json(s.req('PATCH', `/api/items/${ids[0]}`, A, { done: false }));
    const back = await s.json<SyncResponse>(s.req('GET', `/api/sync?cursor=${sync.cursor}`, A));
    expect(back.items.find((i) => i.id === ids[0])).toMatchObject({ done: false, doneAt: null });
  });
});

describe('장보기 묶음', () => {
  let s: ReturnType<typeof setup>;
  let A: string;
  beforeEach(async () => {
    s = setup();
    A = await s.login(s.a.code);
  });

  it('살 것과 함께 만들고, 남은 것을 새 묶음으로 옮기며 끝낸다', async () => {
    const listId = uid('list');
    const milk = uid('i');
    const eggs = uid('i');
    await s.json(s.req('POST', '/api/shopping-lists', A, {
      id: listId, title: '이마트', shopDate: '2026-12-05', items: [{ id: milk, title: '우유', quantity: 2 }, { id: eggs, title: '계란 30구' }],
    }));
    await s.json(s.req('PATCH', `/api/items/${milk}`, A, { done: true }));
    const newListId = uid('list');
    const res = await s.json<{ moved: number }>(s.req('POST', `/api/shopping-lists/${listId}/move-items`, A, {
      newList: { id: newListId, title: '다음 장보기' }, finish: true,
    }));
    expect(res.moved).toBe(1);
    const sync = await s.json<SyncResponse>(s.req('GET', '/api/sync', A));
    expect(sync.shoppingLists.find((l) => l.id === listId)!.finishedAt).not.toBeNull();
    expect(sync.items.find((i) => i.id === eggs)!.listId).toBe(newListId);
    expect(sync.items.find((i) => i.id === milk)).toMatchObject({ listId, quantity: 2, done: true });

    const past = await s.json<PastListsPage>(s.req('GET', '/api/shopping-lists/past', A));
    expect(past.rows.map((r) => r.id)).toEqual([listId]);
    expect(past.items.map((i) => i.id)).toEqual([milk]);
  });

  it('묶음을 지우면 살 것도 함께 지워지고, 복원하면 함께 돌아온다', async () => {
    const listId = uid('list');
    const keep = uid('i');
    const removedBefore = uid('i');
    await s.json(s.req('POST', '/api/shopping-lists', A, { id: listId, title: '코스트코', items: [{ id: keep, title: '휴지' }, { id: removedBefore, title: '물' }] }));
    await s.json(s.req('DELETE', `/api/items/${removedBefore}`, A));
    s.tick(1000);
    await s.json(s.req('DELETE', `/api/shopping-lists/${listId}`, A));
    const trash = await s.json<Page<TrashRow>>(s.req('GET', '/api/trash', A));
    // 묶음과 함께 지운 살 것은 따로 보이지 않는다. 먼저 따로 지운 것은 보인다.
    expect(trash.rows.map((r) => [r.type, r.title])).toEqual([['list', '코스트코'], ['item', '물']]);
    await s.json(s.req('POST', `/api/trash/list/${listId}/restore`, A));
    const sync = await s.json<SyncResponse>(s.req('GET', '/api/sync', A));
    expect(sync.items.map((i) => i.id)).toEqual([keep]);
  });
});

describe('기프티콘', () => {
  let s: ReturnType<typeof setup>;
  let A: string;
  let B: string;
  beforeEach(async () => {
    s = setup();
    A = await s.login(s.a.code);
    B = await s.login(s.b.code);
  });
  afterEach(() => fs.rmSync(s.uploadsDir, { recursive: true, force: true }));

  const upload = (cookie: string, fields: Record<string, string>, image: Uint8Array = jpeg(2000), thumb: Uint8Array = jpeg(200)) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.set('image', new File([image as BlobPart], 'a.jpg', { type: 'image/jpeg' }));
    form.set('thumb', new File([thumb as BlobPart], 't.jpg', { type: 'image/jpeg' }));
    return s.app.request('/api/gifticons', { method: 'POST', headers: { origin: ORIGIN, host: 'localhost', cookie }, body: form });
  };

  it('JPEG만 받고, 이미지는 세션이 있어야 받을 수 있다', async () => {
    const id = uid('g');
    const fields = { id, name: '아메리카노 T', brand: '스타벅스', expiresOn: '2026-12-10', barcodeValue: '1234567890123', barcodeFormat: 'ean_13' };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    expect((await upload(A, fields, png)).status).toBe(400);
    expect((await upload(A, fields)).status).toBe(201);
    const sync = await s.json<SyncResponse>(s.req('GET', '/api/sync', B));
    const g = sync.gifticons.find((x) => x.id === id)!;
    expect(g.thumbName).toMatch(/^[a-f0-9]{32}_t\.jpg$/);
    const img = await s.app.request(`/files/${g.thumbName}`, { headers: { cookie: B } });
    expect(img.status).toBe(200);
    expect(img.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect((await s.app.request(`/files/${g.thumbName}`)).status).toBe(401);
    expect((await s.app.request('/files/..%2Fapp.db', { headers: { cookie: B } })).status).toBe(404);

    // 같은 번호가 있는지만 알려준다.
    expect(await s.json(s.req('GET', '/api/gifticons/barcode-exists?value=1234567890123', B))).toEqual({ exists: true });
    expect(await s.json(s.req('GET', '/api/gifticons/barcode-exists?value=999', B))).toEqual({ exists: false });
    // 새 브랜드는 후보에 추가된다.
    const brands = await s.json<{ name: string; lastUsedAt: number | null }[]>(s.req('GET', '/api/brands', A));
    expect(brands.find((b) => b.name === '스타벅스')!.lastUsedAt).not.toBeNull();
  });

  it('댓글은 두 사람 모두 쓰고 지울 수 있고, 같은 요청이 다시 와도 한 번만 들어간다', async () => {
    const id = uid('g');
    expect((await upload(A, { id, name: '3만원권', brand: '기타', expiresOn: '2027-01-10' })).status).toBe(201);
    const c1 = uid('c');
    const c2 = uid('c');
    expect((await s.req('POST', `/api/gifticons/${id}/comments`, A, { id: c1, text: '5,000원 씀' })).status).toBe(200);
    expect((await s.req('POST', `/api/gifticons/${id}/comments`, A, { id: c1, text: '5,000원 씀' })).status).toBe(200);
    expect((await s.req('POST', `/api/gifticons/${id}/comments`, B, { id: c2, text: '25,000원 남음' })).status).toBe(200);
    expect((await s.req('POST', `/api/gifticons/${id}/comments`, B, { id: uid('c'), text: '  ' })).status).toBe(400);
    expect((await s.req('POST', `/api/gifticons/${uid('g')}/comments`, B, { id: uid('c'), text: 'x' })).status).toBe(404);
    const get = async () => (await s.json<SyncResponse>(s.req('GET', '/api/sync', A))).gifticons.find((x) => x.id === id)!;
    expect((await get()).comments!.map((c) => c.text)).toEqual(['5,000원 씀', '25,000원 남음']);
    // 상대가 쓴 댓글도 지울 수 있다.
    expect((await s.req('DELETE', `/api/gifticons/${id}/comments/${c1}`, B)).status).toBe(200);
    expect((await get()).comments!.map((c) => c.id)).toEqual([c2]);
  });

  it('푸시 구독은 브라우저 회사의 푸시 서버 주소만 받는다', async () => {
    const keys = { p256dh: 'k', auth: 'a' };
    for (const endpoint of ['https://evil.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x']) {
      expect((await s.req('POST', '/api/push/subscribe', B, { endpoint, keys })).status).toBe(400);
    }
    expect((await s.req('POST', '/api/push/subscribe', B, { endpoint: 'https://web.push.apple.com/abc', keys })).status).toBe(200);
  });

  it('사용 완료를 되돌리면 활동 기록도 사라지고 푸시도 가지 않는다', async () => {
    const id = uid('g');
    await upload(A, { id, name: '케이크', brand: '투썸플레이스', expiresOn: '2026-12-31' });
    await s.req('POST', '/api/push/subscribe', B, { endpoint: 'https://fcm.googleapis.com/fcm/send/b', keys: { p256dh: 'k', auth: 'a' } });
    await s.json(s.req('PATCH', `/api/gifticons/${id}`, A, { used: true }));
    await s.json(s.req('PATCH', `/api/gifticons/${id}`, A, { used: false, undo: true }));
    const act = await s.json<{ rows: ActivityRow[] }>(s.req('GET', '/api/activity', B));
    expect(act.rows.map((r) => r.action)).toEqual(['create']);
    // 묶음 대기 시간이 지나면 등록 알림 한 건만 간다.
    await s.pusher.flushActivity(s.b.id);
    expect(s.sent.map((x) => x.payload.body)).toEqual(['가님이 기프티콘 추가 · 투썸플레이스 케이크']);
    const used = await s.json<Page<SyncGifticon>>(s.req('GET', '/api/gifticons/used', A));
    expect(used.rows).toHaveLength(0);
  });

  it('만료 알림은 한국 시간 10시대에 한 번만 보낸다', async () => {
    await upload(A, { id: uid('g'), name: '라떼', brand: '스타벅스', expiresOn: '2026-12-07' }); // D-3
    await s.req('POST', '/api/push/subscribe', B, { endpoint: 'https://fcm.googleapis.com/fcm/send/b', keys: { p256dh: 'k', auth: 'a' } });
    const deps = { db: s.db, hub: s.hub, log: s.log, pusher: s.pusher, uploadsDir: s.uploadsDir, now: s.now };
    expect(await runGifticonExpiry(deps)).toBe(0); // 지금은 12시
    s.tick(-115 * 60 * 1000); // 같은 날 10:05(한국)
    expect(await runGifticonExpiry(deps)).toBe(1); // 구독한 기기가 있는 B에게만. A는 보낼 기기가 없어 기록하지 않는다
    expect(await runGifticonExpiry(deps)).toBe(0);
    expect(s.sent.map((x) => x.payload.body)).toEqual(['스타벅스 라떼 · D-3']);
  });
});

describe('활동과 빨간 점, 휴지통 정리', () => {
  it('상대 활동이 있으면 빨간 점, 활동 화면을 열면 꺼진다. 살 것 여러 개는 한 줄로 묶인다', async () => {
    const s = setup();
    const A = await s.login(s.a.code);
    const B = await s.login(s.b.code);
    const listId = uid('list');
    await s.json(s.req('POST', '/api/shopping-lists', A, { id: listId, title: '마트' }));
    s.tick(1000);
    for (const t of ['우유', '계란', '대파', '두부']) {
      await s.json(s.req('POST', '/api/items', A, { id: uid('i'), type: 'shopping', listId, title: t }));
      s.tick(1000);
    }
    expect((await s.json<MeResponse>(s.req('GET', '/api/me', B))).hasUnreadActivity).toBe(true);
    expect((await s.json<MeResponse>(s.req('GET', '/api/me', A))).hasUnreadActivity).toBe(false);
    const act = await s.json<{ rows: ActivityRow[] }>(s.req('GET', '/api/activity', B));
    expect(act.rows.map((r) => [r.action, r.entityType, r.count])).toEqual([['create', 'shopping_item', 4], ['create', 'shopping_list', 1]]);
    await s.json(s.req('POST', '/api/activity/seen', B));
    expect((await s.json<MeResponse>(s.req('GET', '/api/me', B))).hasUnreadActivity).toBe(false);
  });

  it('30일 지난 휴지통 항목과 활동은 정리 작업이 지운다', async () => {
    const s = setup();
    const A = await s.login(s.a.code);
    const id = uid('todo');
    await s.json(s.req('POST', '/api/items', A, { id, type: 'todo', title: '지울 것', candidates: [{ id: uid('c'), kind: 'text', label: 'a' }, { id: uid('c'), kind: 'text', label: 'b' }] }));
    await s.json(s.req('DELETE', `/api/items/${id}`, A));
    s.tick(29 * DAY);
    const deps = { db: s.db, hub: s.hub, log: s.log, pusher: s.pusher, uploadsDir: s.uploadsDir, now: s.now };
    runCleanup(deps);
    expect((await s.json<Page<TrashRow>>(s.req('GET', '/api/trash', A))).rows).toHaveLength(1);
    s.tick(2 * DAY);
    runCleanup(deps);
    expect((await s.json<Page<TrashRow>>(s.req('GET', '/api/trash', A))).rows).toHaveLength(0);
    expect((await s.json<{ rows: ActivityRow[] }>(s.req('GET', '/api/activity', A))).rows).toHaveLength(0);
  });
});

describe('요청 검사(계획서 3.2절)', () => {
  it('JSON이 아닌 본문은 415, 100KB를 넘으면 413', async () => {
    const s = setup();
    const A = await s.login(s.a.code);
    const form = await s.app.request('/api/items', { method: 'POST', headers: { origin: ORIGIN, host: 'localhost', cookie: A, 'content-type': 'text/plain' }, body: 'x' });
    expect(form.status).toBe(415);
    const big = await s.req('POST', '/api/items', A, { id: uid('n'), type: 'note', title: 'x', body: 'ㄱ'.repeat(60_000) });
    expect(big.status).toBe(413);
  });
});

describe('캘린더', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Seoul', 'BEGIN:STANDARD', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:KST', 'DTSTART:19700101T000000', 'END:STANDARD', 'END:VTIMEZONE',
    // 매주 월요일 19시(한국), 12/14는 20시로 옮김, 12/21은 빠짐
    'BEGIN:VEVENT', 'UID:weekly@google.com', 'SUMMARY:운동', 'DTSTART;TZID=Asia/Seoul:20261207T190000', 'DTEND;TZID=Asia/Seoul:20261207T200000',
    'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE;TZID=Asia/Seoul:20261221T190000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:weekly@google.com', 'RECURRENCE-ID;TZID=Asia/Seoul:20261214T190000', 'SUMMARY:운동(늦게)',
    'DTSTART;TZID=Asia/Seoul:20261214T200000', 'DTEND;TZID=Asia/Seoul:20261214T210000', 'END:VEVENT',
    // UTC로 적힌 일정: 12/31 15:30Z = 한국 1/1 00:30
    'BEGIN:VEVENT', 'UID:utc@google.com', 'SUMMARY:새해', 'DTSTART:20261231T153000Z', 'DTEND:20261231T163000Z', 'END:VEVENT',
    // 종일 일정(12/24~12/25, DTEND는 다음 날)
    'BEGIN:VEVENT', 'UID:allday@google.com', 'SUMMARY:크리스마스', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261226', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  it('반복, 예외, 빠진 날, UTC, 종일 일정을 한국 시간으로 펼친다', () => {
    const events = parseIcs(ics, '2026-12-01', '2027-01-31');
    expect(events.map((e) => [e.title, e.startDate, e.startTime, e.endDate, e.endTime, e.allDay])).toEqual([
      ['운동', '2026-12-07', '19:00', '2026-12-07', '20:00', false],
      ['운동(늦게)', '2026-12-14', '20:00', '2026-12-14', '21:00', false],
      ['크리스마스', '2026-12-24', null, '2026-12-25', null, true],
      ['운동', '2026-12-28', '19:00', '2026-12-28', '20:00', false],
      ['새해', '2027-01-01', '00:30', '2027-01-01', '01:30', false],
    ]);
  });

  it('몇 년 전에 시작한 매일 반복 일정도 빠지지 않고, 자정에 끝나는 일정은 다음 날로 넘어가지 않는다', () => {
    const cal = (body: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...body, 'END:VCALENDAR'].join('\r\n');
    const daily = parseIcs(cal([
      'BEGIN:VEVENT', 'UID:old-daily', 'SUMMARY:약 먹기', 'DTSTART:20200101T000000Z', 'DTEND:20200101T001000Z', 'RRULE:FREQ=DAILY', 'END:VEVENT',
    ]), '2026-12-01', '2026-12-31');
    expect(daily.length).toBe(31);
    expect(daily[0]).toMatchObject({ startDate: '2026-12-01', startTime: '09:00' });
    const late = parseIcs(cal([
      'BEGIN:VEVENT', 'UID:late', 'SUMMARY:야식', 'DTSTART:20261210T130000Z', 'DTEND:20261210T150000Z', 'END:VEVENT',
    ]), '2026-12-01', '2026-12-31');
    expect(late.map((e) => [e.startDate, e.startTime, e.endDate, e.endTime])).toEqual([['2026-12-10', '22:00', '2026-12-10', '23:59']]);
  });

  it('구글 주소만 받고, 주소는 응답에 넣지 않으며, 바뀐 때만 신호를 보낸다', async () => {
    const s = setup();
    const A = await s.login(s.a.code);
    expect((await s.req('PUT', '/api/calendar/source', A, { icalUrl: 'https://evil.example/x.ics' })).status).toBe(400);
    const url = 'https://calendar.google.com/calendar/ical/abc%40gmail.com/private-secret/basic.ics';
    await s.json(s.req('PUT', '/api/calendar/source', A, { icalUrl: url }));
    const signals: string[] = [];
    s.hub.add('watch', s.b.id, (d) => signals.push(d));
    const opts = { db: s.db, hub: s.hub, now: s.now, fetchIcs: async () => ics };
    expect(await syncCalendar(opts, s.a.id)).toBe(true);
    expect(await syncCalendar(opts, s.a.id)).toBe(false);
    expect(signals).toEqual([JSON.stringify({ t: ['calendar'] })]);
    const status = await (await s.req('GET', '/api/calendar/source', A)).text();
    expect(status).not.toContain('private-secret');
    expect(JSON.parse(status)).toMatchObject({ connected: true, lastError: null });
    const dec = await s.json<{ title: string }[]>(s.req('GET', '/api/calendar?month=2026-12', A));
    expect(dec.map((e) => e.title).sort()).toEqual(['운동', '운동', '운동(늦게)', '크리스마스']);

    // 실패하면 이유만 남기고 주소는 남기지 않는다.
    await syncCalendar({ ...opts, fetchIcs: async () => { throw new Error('HTTP 404'); } }, s.a.id);
    const src = s.db.select().from(calendarSources).get()!;
    expect(src.lastError).toContain('HTTP 404');
    expect(src.lastError).not.toContain('google');
  });
});
