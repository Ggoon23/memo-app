import { describe, expect, it } from 'vitest';
import {
  addDays, archiveCutoffMs, diffDays, formatShortDate, isArchived, isDateString, kstDate,
  relativeDayLabel, thisWeekend, todayKST, weekdayKo,
} from './time.ts';
import { parseShoppingInput } from './quantity.ts';
import { isHttpUrl, linkify, shortenUrl } from './link.ts';
import { matchesBrand, searchBrands, toChosung } from './chosung.ts';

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
