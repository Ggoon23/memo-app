import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { PRESET_BRANDS } from '@memo/shared';
import { generateInviteCode, hashInviteCode } from './auth.ts';
import type { Db } from './db/index.ts';
import { brands, sessions, settings, users } from './db/schema.ts';

export interface SeedUser {
  name: string;
  color: string;
}

export interface SeededUser extends SeedUser {
  id: string;
  /** 초대코드 원문. 이때만 볼 수 있다. */
  code: string;
}

/** 두 사용자와 기본 브랜드를 만든다. 이미 사용자가 있으면 오류. */
export function seed(db: Db, seedUsers: [SeedUser, SeedUser]): SeededUser[] {
  if (db.select({ id: users.id }).from(users).all().length > 0) {
    throw new Error('이미 사용자가 있습니다. 코드를 다시 만들려면 reissue-code를 쓰세요.');
  }
  const created: SeededUser[] = [];
  for (const u of seedUsers) {
    const id = randomUUID();
    const code = generateInviteCode();
    db.insert(users).values({ id, name: u.name, color: u.color, inviteCodeHash: hashInviteCode(code) }).run();
    db.insert(settings).values({ userId: id }).run();
    created.push({ ...u, id, code });
  }
  ensurePresetBrands(db);
  return created;
}

/**
 * 기본 브랜드 목록에 새로 생긴 이름을 넣는다. 서버가 시작할 때마다 부른다.
 * 이미 있는 이름(숨긴 것, 직접 추가한 것 포함)은 건드리지 않는다.
 */
export function ensurePresetBrands(db: Db): void {
  for (const name of PRESET_BRANDS) {
    db.insert(brands).values({ id: randomUUID(), name, isPreset: true }).onConflictDoNothing().run();
  }
}

/** 새 코드를 만들고 기존 코드와 그 사용자의 세션을 모두 무효로 한다. */
export function reissueCode(db: Db, name: string): string {
  const user = db.select().from(users).where(eq(users.name, name)).get();
  if (!user) throw new Error(`사용자를 찾지 못했습니다: ${name}`);
  const code = generateInviteCode();
  db.update(users).set({ inviteCodeHash: hashInviteCode(code) }).where(eq(users.id, user.id)).run();
  db.delete(sessions).where(eq(sessions.userId, user.id)).run();
  return code;
}
