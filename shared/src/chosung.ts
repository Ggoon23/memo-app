// 계획서 8.4절: 브랜드 자동완성. 부분 일치('벅스' → 스타벅스)와 초성('ㅅㅌㅂ' → 스타벅스).

const CHOSUNG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
] as const;
const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

/** 한글 음절은 초성으로, 나머지 글자는 그대로 둔다. */
export function toChosung(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code >= HANGUL_START && code <= HANGUL_END) {
      out += CHOSUNG[Math.floor((code - HANGUL_START) / 588)];
    } else {
      out += ch;
    }
  }
  return out;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '');
}

function isChosungOnly(text: string): boolean {
  return text.length > 0 && /^[ㄱ-ㅎ]+$/.test(text);
}

export function matchesBrand(query: string, name: string): boolean {
  const q = normalize(query);
  if (!q) return false;
  const n = normalize(name);
  if (isChosungOnly(q)) return toChosung(n).includes(q);
  return n.includes(q);
}

export interface BrandCandidate {
  id: string;
  name: string;
  lastUsedAt: number | null;
  hidden?: boolean;
}

/** 최근에 쓴 브랜드 먼저, 그다음 이름순. 숨긴 후보는 뺀다. */
export function searchBrands<T extends BrandCandidate>(query: string, brands: T[], limit = 5): T[] {
  return brands
    .filter((b) => !b.hidden && matchesBrand(query, b.name))
    .sort((a, b) => {
      const ua = a.lastUsedAt ?? 0;
      const ub = b.lastUsedAt ?? 0;
      if (ua !== ub) return ub - ua;
      return a.name.localeCompare(b.name, 'ko');
    })
    .slice(0, limit);
}
