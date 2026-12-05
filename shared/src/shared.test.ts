import { describe, expect, it } from 'vitest';
import {
  addDays, archiveCutoffMs, diffDays, formatShortDate, isArchived, isDateString, kstDate,
  relativeDayLabel, thisWeekend, todayKST, weekdayKo,
} from './time.ts';
import { findExpiryDate } from './expiry.ts';
import { parseShoppingInput } from './quantity.ts';
import { isHttpUrl, linkify, shortenUrl } from './link.ts';
import { matchesBrand, searchBrands, toChosung } from './chosung.ts';
import { activitySentence, buildSummary, decideGrouping, formatActivity, parseSummary } from './activity.ts';
import { gifticonDday, gifticonSections, groupDigits, summarizeList, upcomingLists, weekOfMonthLabel } from './views.ts';
import type { SyncGifticon, SyncItem, SyncShoppingList } from './types.ts';

const utc = (s: string) => Date.parse(s);

describe('한국 시간 날짜', () => {
  it('UTC 15시가 넘으면 한국은 다음 날이다', () => {
    expect(kstDate(utc('2026-12-04T14:59:59Z'))).toBe('2026-12-04');
    expect(kstDate(utc('2026-12-04T15:00:00Z'))).toBe('2026-12-05');
    expect(todayKST(utc('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });
  it('날짜 더하기와 차이', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(diffDays('2026-12-10', '2026-12-04')).toBe(6);
  });
  it('요일과 표시', () => {
    expect(weekdayKo('2026-12-04')).toBe('금');
    expect(formatShortDate('2026-12-05')).toBe('12/5 (토)');
    expect(relativeDayLabel('2026-12-05', '2026-12-04')).toBe('내일');
    expect(relativeDayLabel('2026-12-04', '2026-12-04')).toBe('오늘');
    expect(relativeDayLabel('2026-12-07', '2026-12-04')).toBe('D-3');
    expect(relativeDayLabel('2026-12-01', '2026-12-04')).toBe('지남');
  });
  it('이번 주말', () => {
    expect(thisWeekend('2026-12-04')).toBe('2026-12-05'); // 금 → 토
    expect(thisWeekend('2026-12-05')).toBe('2026-12-05'); // 토 → 오늘
    expect(thisWeekend('2026-12-06')).toBe('2026-12-06'); // 일 → 오늘
    expect(thisWeekend('2026-12-07')).toBe('2026-12-12'); // 월 → 토
  });
  it('날짜 형식 검사', () => {
    expect(isDateString('2026-12-04')).toBe(true);
    expect(isDateString('2026-02-30')).toBe(false);
    expect(isDateString('2026-12-4')).toBe(false);
  });
});

describe('완료 보관 판정', () => {
  const now = utc('2026-12-04T03:00:00Z'); // 한국 12/4 12시
  it('완료한 한국 날짜로부터 7일이 지나야 보관', () => {
    expect(isArchived(null, now)).toBe(false);
    expect(isArchived(utc('2026-11-28T00:00:00Z'), now)).toBe(false); // 11/28 완료, 6일 지남
    expect(isArchived(utc('2026-11-27T14:59:00Z'), now)).toBe(true); // 한국 11/27 23:59 완료, 7일 지남
    expect(isArchived(utc('2026-11-27T15:00:00Z'), now)).toBe(false); // 한국 11/28 0시 완료
  });
  it('서버 경계값이 같은 판정을 낸다', () => {
    const cutoff = archiveCutoffMs(now);
    for (const t of ['2026-11-27T14:59:59Z', '2026-11-27T15:00:00Z', '2026-11-20T00:00:00Z', '2026-12-03T00:00:00Z']) {
      expect(utc(t) < cutoff).toBe(isArchived(utc(t), now));
    }
  });
});

describe('장보기 수량 인식', () => {
  it('끝에 따로 붙은 숫자는 수량', () => {
    expect(parseShoppingInput('우유 2')).toEqual({ title: '우유', quantity: 2 });
    expect(parseShoppingInput('  키친타월   3 ')).toEqual({ title: '키친타월', quantity: 3 });
    expect(parseShoppingInput('계란 30구 2')).toEqual({ title: '계란 30구', quantity: 2 });
    expect(parseShoppingInput('우유2')).toEqual({ title: '우유', quantity: 2 });
    expect(parseShoppingInput('키친타월 12')).toEqual({ title: '키친타월', quantity: 12 });
    expect(parseShoppingInput('A4')).toEqual({ title: 'A4', quantity: 1 });
    expect(parseShoppingInput('비타500')).toEqual({ title: '비타500', quantity: 1 });
  });
  it('낱말의 일부인 숫자는 이름', () => {
    expect(parseShoppingInput('계란 30구')).toEqual({ title: '계란 30구', quantity: 1 });
    expect(parseShoppingInput('콜라 1.5L')).toEqual({ title: '콜라 1.5L', quantity: 1 });
    expect(parseShoppingInput('두부')).toEqual({ title: '두부', quantity: 1 });
    expect(parseShoppingInput('7')).toEqual({ title: '7', quantity: 1 });
  });
  it('범위를 벗어난 숫자는 이름', () => {
    expect(parseShoppingInput('우유 0')).toEqual({ title: '우유 0', quantity: 1 });
    expect(parseShoppingInput('건전지 100')).toEqual({ title: '건전지 100', quantity: 1 });
  });
});

describe('링크', () => {
  it('http, https만 링크', () => {
    expect(isHttpUrl('https://naver.me/abc')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('그냥 글')).toBe(false);
  });
  it('줄여서 보여준다', () => {
    expect(shortenUrl('https://www.naver.me/5xYz')).toBe('naver.me/5xYz');
    expect(shortenUrl('https://map.naver.com/p/entry/place/1234567890?c=15')).toBe('map.naver.com/p/entry/place/12…');
    expect(shortenUrl('http://example.com/')).toBe('example.com');
  });
  it('글에서 주소를 찾아 나눈다', () => {
    const parts = linkify('후보 정리: https://blog.naver.com/a/1. 그리고 javascript:alert(1)');
    expect(parts).toEqual([
      { type: 'text', value: '후보 정리: ' },
      { type: 'link', href: 'https://blog.naver.com/a/1', label: 'blog.naver.com/a/1' },
      { type: 'text', value: '. 그리고 javascript:alert(1)' },
    ]);
    expect(linkify('주소 없음')).toEqual([{ type: 'text', value: '주소 없음' }]);
  });
});

describe('브랜드 검색', () => {
  it('초성 변환', () => {
    expect(toChosung('스타벅스')).toBe('ㅅㅌㅂㅅ');
    expect(toChosung('메가MGC커피')).toBe('ㅁㄱMGCㅋㅍ');
  });
  it('부분 일치와 초성 일치', () => {
    expect(matchesBrand('벅스', '스타벅스')).toBe(true);
    expect(matchesBrand('ㅅㅌㅂ', '스타벅스')).toBe(true);
    expect(matchesBrand('mgc', '메가MGC커피')).toBe(true);
    expect(matchesBrand('ㅋㅍ', '스타벅스')).toBe(false);
    expect(matchesBrand('', '스타벅스')).toBe(false);
  });
  it('최근 사용 먼저, 숨긴 것은 제외', () => {
    const brands = [
      { id: '1', name: '컴포즈커피', lastUsedAt: null },
      { id: '2', name: '메가MGC커피', lastUsedAt: 100 },
      { id: '3', name: '이디야커피', lastUsedAt: null },
      { id: '4', name: '커피빈', lastUsedAt: 200, hidden: true },
    ];
    expect(searchBrands('커', brands).map((b) => b.name)).toEqual(['메가MGC커피', '이디야커피', '컴포즈커피']);
  });
});

describe('활동 묶기', () => {
  const row = (over: Partial<import('./activity.ts').ActivityRowLike> = {}) => ({
    actorId: 'a', action: 'create', entityType: 'shopping_item', entityId: 'i1', parentId: 'list1', count: 1,
    summary: buildSummary({ title: '우유', context: '이마트' }), updatedAt: 1_000_000, ...over,
  });
  const input = (over: Partial<import('./activity.ts').ActivityInput> = {}) => ({
    actorId: 'a', action: 'create' as const, entityType: 'shopping_item' as const, entityId: 'i2', parentId: 'list1',
    title: '계란 30구', context: '이마트', ...over,
  });

  it('같은 사람이 같은 묶음에 2분 안에 이어서 하면 합친다', () => {
    const d = decideGrouping(row(), input(), 1_000_000 + 60_000);
    expect(d.kind).toBe('merge');
    if (d.kind === 'merge') {
      expect(d.count).toBe(2);
      expect(parseSummary(d.summary).titles).toEqual(['우유', '계란 30구']);
    }
  });

  it('2분이 지나거나, 다른 사람이거나, 다른 묶음이면 새 행', () => {
    expect(decideGrouping(row(), input(), 1_000_000 + 2 * 60_000 + 1).kind).toBe('new');
    expect(decideGrouping(row({ actorId: 'b' }), input(), 1_000_100).kind).toBe('new');
    expect(decideGrouping(row(), input({ parentId: 'list2' }), 1_000_100).kind).toBe('new');
    expect(decideGrouping(row(), input({ action: 'check' }), 1_000_100).kind).toBe('new');
    expect(decideGrouping(null, input(), 1_000_100).kind).toBe('new');
  });

  it('이름은 앞의 3개까지만 두고 "외 N개"로 보여준다', () => {
    let last = row();
    for (const [i, t] of ['계란 30구', '대파', '두부', '콩나물'].entries()) {
      const d = decideGrouping(last, input({ entityId: `x${i}`, title: t }), last.updatedAt + 1000);
      if (d.kind !== 'merge') throw new Error('묶여야 한다');
      last = { ...last, count: d.count, summary: d.summary, updatedAt: last.updatedAt + 1000 };
    }
    expect(activitySentence('준호', last)).toBe('준호님이 살 것 5개 추가 · 우유, 계란 30구, 대파 외 2개');
  });

  it('같은 메모의 수정은 10분 안이면 한 건', () => {
    const note = row({ action: 'update', entityType: 'note', entityId: 'n1', parentId: null });
    const next = input({ action: 'update', entityType: 'note', entityId: 'n1', parentId: null, title: '여행 준비' });
    expect(decideGrouping(note, next, 1_000_000 + 9 * 60_000).kind).toBe('touch');
    expect(decideGrouping(note, next, 1_000_000 + 11 * 60_000).kind).toBe('new');
    // 다른 메모 수정은 합치지 않는다.
    expect(decideGrouping(note, { ...next, entityId: 'n2' }, 1_000_100).kind).toBe('new');
  });

  it('할 일 여러 개를 빠르게 추가하면 한 줄로 합친다', () => {
    const todo = row({ entityType: 'todo', parentId: null, summary: buildSummary({ title: '세탁소' }) });
    const d = decideGrouping(todo, input({ entityType: 'todo', parentId: null, title: '은행', context: undefined }), 1_000_500);
    expect(d.kind).toBe('merge');
  });

  it('문장 만들기', () => {
    expect(formatActivity({ action: 'complete', entityType: 'todo', count: 1, summary: buildSummary({ title: '세탁소 가기' }) }))
      .toBe('할 일 완료 · 세탁소 가기');
    expect(formatActivity({ action: 'candidate_choose', entityType: 'todo', count: 1, summary: buildSummary({ title: '여행지', context: '여행지', result: '가평' }) }))
      .toBe('후보 확정 · 여행지 → 가평');
    expect(formatActivity({ action: 'use', entityType: 'gifticon', count: 1, summary: buildSummary({ title: '스타벅스 아메리카노' }) }))
      .toBe('기프티콘 사용 · 스타벅스 아메리카노');
  });
});

describe('화면 문구(views)', () => {
  const item = (over: Partial<SyncItem>): SyncItem => ({
    id: Math.random().toString(36), type: 'shopping', listId: 'L', title: '', bodyPreview: null, hasBody: false, candidateCount: 0,
    chosenLabel: null, done: false, doneAt: null, dueDate: null, quantity: 1, pinned: false, createdBy: 'a', updatedBy: 'a',
    createdAt: 0, updatedAt: 0, ...over,
  });
  const list = (over: Partial<SyncShoppingList>): SyncShoppingList => ({
    id: 'L', title: '이마트', shopDate: null, finishedAt: null, createdBy: 'a', updatedBy: 'a', createdAt: 0, updatedAt: 0, ...over,
  });

  it('완료 보관함 주 이름: 그 주 일요일이 속한 달, 1일이 든 주가 첫째 주', () => {
    // 2026-11-01은 일요일. 10/26(월)~11/1(일)이 11월 첫째 주.
    expect(weekOfMonthLabel('2026-10-26')).toBe('11월 첫째 주');
    expect(weekOfMonthLabel('2026-11-16')).toBe('11월 넷째 주');
    expect(weekOfMonthLabel('2026-11-23')).toBe('11월 다섯째 주');
    expect(weekOfMonthLabel('2026-11-30')).toBe('12월 첫째 주');
  });

  it('장보기 카드: 앞 3개와 수량, 날짜 표시', () => {
    const items = [
      item({ title: '우유', quantity: 2, createdAt: 1 }),
      item({ title: '계란 30구', createdAt: 2 }),
      item({ title: '대파', createdAt: 3 }),
      item({ title: '두부', createdAt: 4 }),
      item({ title: '양파', createdAt: 5, done: true }),
    ];
    const s = summarizeList(list({ shopDate: '2026-12-05' }), items, '2026-12-04');
    expect(s.preview).toBe('우유 ×2 · 계란 30구 · 대파 외 1개');
    expect(s.dateLabel).toBe('12/5 (토) · 내일');
    expect([s.done, s.total]).toEqual([1, 5]);
    expect(summarizeList(list({ shopDate: '2026-12-01' }), [], '2026-12-04')).toMatchObject({ dateLabel: '12/1 (화) · 지남', overdue: true });
    expect(summarizeList(list({ shopDate: '2026-11-29', finishedAt: 1 }), [], '2026-12-04').dateLabel).toBe('11/29 (일) · 끝남');
    expect(summarizeList(list({}), [], '2026-12-04').dateLabel).toBe('날짜 미정');
  });

  it('다가오는 장보기: 지난 것 맨 위, 날짜 가까운 순, 날짜 없는 것 뒤', () => {
    const lists = [
      list({ id: 'none', shopDate: null }),
      list({ id: 'later', shopDate: '2026-12-10' }),
      list({ id: 'past', shopDate: '2026-12-01' }),
      list({ id: 'soon', shopDate: '2026-12-05' }),
      list({ id: 'done', shopDate: '2026-12-02', finishedAt: 1 }),
    ];
    expect(upcomingLists(lists, [], '2026-12-04').map((s) => s.list.id)).toEqual(['past', 'soon', 'later', 'none']);
  });

  it('기프티콘 구역과 D-day', () => {
    const g = (id: string, expiresOn: string, usedAt: number | null = null): SyncGifticon => ({
      id, name: id, brand: 'b', thumbName: null, imageName: null, barcodeValue: null, barcodeFormat: null, expiresOn, memo: null,
      usedAt, usedBy: null, createdBy: 'a', createdAt: 0, updatedAt: 0,
    });
    const s = gifticonSections([g('a', '2026-12-10'), g('b', '2026-12-04'), g('c', '2027-01-01'), g('d', '2026-12-01'), g('e', '2026-12-05', 1)], '2026-12-04');
    expect(s.soon.map((x) => x.id)).toEqual(['b', 'a']);
    expect(s.later.map((x) => x.id)).toEqual(['c']);
    expect(s.expired.map((x) => x.id)).toEqual(['d']);
    expect(gifticonDday('2026-12-04', '2026-12-04')).toBe('오늘까지');
    expect(gifticonDday('2026-12-03', '2026-12-04')).toBe('만료됨');
    expect(gifticonDday('2026-12-10', '2026-12-04')).toBe('D-6');
    expect(groupDigits('9012345678901234')).toBe('9012 3456 7890 1234');
  });
});

describe('사진 글에서 유효기간 찾기', () => {
  const today = '2026-12-05';
  it('여러 표기를 읽는다', () => {
    expect(findExpiryDate('유효기간 2027.03.31', today)).toBe('2027-03-31');
    expect(findExpiryDate('2027년 3월 31일까지 사용 가능', today)).toBe('2027-03-31');
    expect(findExpiryDate('사용기한: 2027 - 03 - 31', today)).toBe('2027-03-31');
    expect(findExpiryDate('교환 기간 2026.12.01 ~ 2027.03.01', today)).toBe('2027-03-01');
  });
  it('주문일이 아니라 유효기간을 고른다', () => {
    expect(findExpiryDate(['주문일 2026.12.01', '유효기간 2026.12.31', ''].join('\n'), today)).toBe('2026-12-31');
    expect(findExpiryDate(['결제 2027.01.05', '2026.12.31 까지'].join('\n'), today)).toBe('2026-12-31');
  });
  it('날짜가 아니거나 말이 안 되는 날짜는 버린다', () => {
    expect(findExpiryDate('바코드 2026 1234 5678', today)).toBeNull();
    expect(findExpiryDate('2026.13.45', today)).toBeNull();
    expect(findExpiryDate('2019.01.01', today)).toBeNull();
    expect(findExpiryDate('', today)).toBeNull();
  });
});
