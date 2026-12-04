// 임시 앱 아이콘을 만든다(외부 라이브러리 없이 PNG를 직접 쓴다).
// 실행: node scripts/make-icons.mjs
// 앱 이름과 아이콘이 정해지면(계획서 12장) web/public의 PNG를 바꾸면 된다.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public');
const ACCENT = [0x2f, 0x5d, 0x50];
const PAPER = [0xff, 0xff, 0xff];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

/** 둥근 사각형 안인지. 좌표는 0~1 */
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** scale: 그림이 차지하는 비율. maskable은 가장자리가 잘리므로 작게 그린다. */
function icon(size, scale) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const s = (v) => 0.5 + (v - 0.5) * scale;
  for (let py = 0; py < size; py++) {
    const row = py * (size * 3 + 1);
    raw[row] = 0;
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / size;
      const y = (py + 0.5) / size;
      let color = ACCENT;
      // 흰 종이
      if (inRoundRect(x, y, s(0.24), s(0.2), s(0.76), s(0.8), 0.06 * scale)) color = PAPER;
      // 글 세 줄
      for (const [ly, lx1] of [[0.36, 0.66], [0.5, 0.66], [0.64, 0.52]]) {
        if (inRoundRect(x, y, s(0.34), s(ly - 0.025), s(lx1), s(ly + 0.025), 0.025 * scale)) color = ACCENT;
      }
      raw.set(color, row + 1 + px * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 비트 깊이
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(path.join(out, 'icons'), { recursive: true });
writeFileSync(path.join(out, 'icons', 'icon-192.png'), icon(192, 1));
writeFileSync(path.join(out, 'icons', 'icon-512.png'), icon(512, 1));
writeFileSync(path.join(out, 'icons', 'maskable-512.png'), icon(512, 0.72));
writeFileSync(path.join(out, 'apple-touch-icon.png'), icon(180, 0.9));
console.log('아이콘을 만들었습니다:', out);
