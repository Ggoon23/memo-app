// 계획서 8.9절: http/https 주소만 링크로 만들고, 줄여서 보여준다.

export const LINK_DISPLAY_MAX = 30;

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 'https://www.map.naver.com/p/entry/place/123456' → 'map.naver.com/p/entry/place/12…' */
export function shortenUrl(url: string, max: number = LINK_DISPLAY_MAX): string {
  let s = url.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  s = s.replace(/\/$/, '');
  try {
    s = decodeURI(s);
  } catch {
    // 잘못된 % 인코딩이면 그대로 둔다.
  }
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  return chars.slice(0, max).join('') + '…';
}

export type TextPart = { type: 'text'; value: string } | { type: 'link'; href: string; label: string };

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCT = /[.,!?;:)\]}'"]+$/;

/** 글에서 주소를 찾아 글자 조각과 링크 조각으로 나눈다. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    let href = match[0];
    const start = match.index;
    const trailing = TRAILING_PUNCT.exec(href);
    if (trailing) href = href.slice(0, -trailing[0].length);
    if (!isHttpUrl(href)) continue;
    if (start > last) parts.push({ type: 'text', value: text.slice(last, start) });
    parts.push({ type: 'link', href, label: shortenUrl(href) });
    last = start + href.length;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}
