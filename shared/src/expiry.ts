// 기프티콘 사진에서 읽은 글(OCR)에서 유효기간으로 보이는 날짜를 고른다.
// 글자 인식은 틀릴 수 있으므로 결과는 "미리 채워 주는 값"으로만 쓰고, 사람이 확인한다.
import { addDays, isDateString } from './time.ts';

const DATE = /(20\d{2})\s*[.\-/,년]\s*(\d{1,2})\s*[.\-/,월]\s*(\d{1,2})/g;
/** 유효기간을 뜻하는 말 */
const GOOD = /유효|기한|기간|까지|만료|사용\s*가능|expire|valid/i;
/** 유효기간이 아닌 날짜에 붙는 말 */
const BAD = /주문|구매|결제|발행|발급|선물\s*한|보낸|받은/;

/** 찾으면 'YYYY-MM-DD', 못 찾으면 null. today는 한국 날짜. */
export function findExpiryDate(text: string, today: string): string | null {
  const min = addDays(today, -31);
  const max = addDays(today, 366 * 6);
  let best: { date: string; score: number } | null = null;
  for (const line of text.split(/\r?\n/)) {
    for (const m of line.matchAll(DATE)) {
      const date = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
      if (!isDateString(date) || date < min || date > max) continue;
      const before = line.slice(0, m.index);
      const after = line.slice(m.index + m[0].length, m.index + m[0].length + 8);
      let score = 0;
      if (GOOD.test(before) || GOOD.test(after)) score += 2;
      // '2026.01.01 ~ 2026.12.31'의 뒤쪽 날짜
      if (/[~\-–]\s*$/.test(before) && DATE.test(before)) score += 1;
      DATE.lastIndex = 0;
      if (BAD.test(before) && !GOOD.test(before)) score -= 2;
      // 점수가 같으면 더 늦은 날짜(유효기간은 보통 사진 속 날짜 중 가장 늦다).
      if (!best || score > best.score || (score === best.score && date > best.date)) best = { date, score };
    }
  }
  return best ? best.date : null;
}
