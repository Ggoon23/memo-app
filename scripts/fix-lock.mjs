// 윈도우에서 npm install을 하면 package-lock.json에서 다른 운영체제용 선택 설치 항목
// (@esbuild/linux-x64 등)이 빠질 때가 있다. 그러면 배포의 `npm ci`가 "Missing: … from lock file"로 실패한다.
// 이 스크립트는 마지막 커밋의 잠금 파일에서 빠진 항목을 되살리고, 그래도 없는 것이 있으면 알려준다.
//   의존성을 추가·변경한 뒤:  node scripts/fix-lock.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const FILE = 'package-lock.json';
const lock = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const old = JSON.parse(execFileSync('git', ['show', `HEAD:${FILE}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

/** 어떤 패키지(key)가 요구하는 name이 잠금 파일의 어디에 있는지 찾는다(가까운 node_modules부터). */
function resolve(packages, key, name) {
  let dir = key;
  for (;;) {
    const candidate = `${dir ? `${dir}/` : ''}node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!dir) return null;
    const i = dir.lastIndexOf('node_modules/');
    dir = i <= 0 ? '' : dir.slice(0, i).replace(/\/$/, '');
  }
}

let restored = 0;
const missing = [];
for (const [key, pkg] of Object.entries(lock.packages)) {
  for (const [name, range] of Object.entries(pkg.optionalDependencies ?? {})) {
    if (resolve(lock.packages, key, name)) continue;
    const from = resolve(old.packages, key, name);
    const entry = from ? old.packages[from] : null;
    // 요구하는 버전과 정확히 같을 때만 되살린다(범위 표기는 버전이 같은지 알 수 없어 넘긴다).
    if (entry && (entry.version === range || range === `^${entry.version}` || range === `~${entry.version}`)) {
      lock.packages[from] = entry;
      restored++;
    } else {
      missing.push(`${key || '(root)'} → ${name}@${range}`);
    }
  }
}

const sorted = {};
for (const k of Object.keys(lock.packages).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a < b ? -1 : a > b ? 1 : 0))) sorted[k] = lock.packages[k];
lock.packages = sorted;
if (restored > 0) fs.writeFileSync(FILE, `${JSON.stringify(lock, null, 2)}\n`);

console.log(`되살린 항목: ${restored}개`);
if (missing.length > 0) {
  console.log(`잠금 파일에 없는 선택 설치 항목 ${missing.length}개(직접 넣어야 배포가 된다):`);
  for (const m of missing) console.log(`  ${m}`);
  process.exitCode = 1;
}
