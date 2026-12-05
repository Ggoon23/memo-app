// 실제 삭제. 휴지통의 "지금 완전 삭제"와 하루 한 번 도는 정리 작업이 같이 쓴다(계획서 3.5절).
import fs from 'node:fs';
import path from 'node:path';
import { and, inArray, isNotNull, lt } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from './db/index.ts';
import { candidateChecks, candidates, gifticons, items, shoppingLists } from './db/schema.ts';

function purgeCandidatesOf(db: Db, itemIds: string[]) {
  if (itemIds.length === 0) return;
  const ids = db.select({ id: candidates.id }).from(candidates).where(inArray(candidates.itemId, itemIds)).all().map((r) => r.id);
  if (ids.length > 0) {
    db.delete(candidateChecks).where(inArray(candidateChecks.candidateId, ids)).run();
    db.delete(candidates).where(inArray(candidates.id, ids)).run();
  }
}

export function purgeItems(db: Db, ids: string[]) {
  if (ids.length === 0) return;
  db.transaction(() => {
    purgeCandidatesOf(db, ids);
    db.delete(items).where(inArray(items.id, ids)).run();
  });
}

export function purgeLists(db: Db, ids: string[]) {
  if (ids.length === 0) return;
  db.transaction(() => {
    const itemIds = db.select({ id: items.id }).from(items).where(inArray(items.listId, ids)).all().map((r) => r.id);
    purgeCandidatesOf(db, itemIds);
    if (itemIds.length > 0) db.delete(items).where(inArray(items.id, itemIds)).run();
    db.delete(shoppingLists).where(inArray(shoppingLists.id, ids)).run();
  });
}

/** 기프티콘은 이미지 파일도 함께 지운다. */
export function purgeGifticons(db: Db, ids: string[], uploadsDir: string) {
  if (ids.length === 0) return;
  const rows = db.select({ image: gifticons.imageName, thumb: gifticons.thumbName }).from(gifticons).where(inArray(gifticons.id, ids)).all();
  db.delete(gifticons).where(inArray(gifticons.id, ids)).run();
  for (const r of rows) {
    for (const name of [r.image, r.thumb]) {
      if (name) fs.rmSync(path.join(uploadsDir, name), { force: true });
    }
  }
}

/** cutoff 이전에 지운 것을 모두 실제로 지운다. 지운 개수를 돌려준다. */
export function purgeDeletedBefore(db: Db, cutoff: number, uploadsDir: string): number {
  const old = (t: { deletedAt: AnySQLiteColumn }) => and(isNotNull(t.deletedAt), lt(t.deletedAt, cutoff));
  const listIds = db.select({ id: shoppingLists.id }).from(shoppingLists).where(old(shoppingLists)).all().map((r) => r.id);
  const itemIds = db.select({ id: items.id }).from(items).where(old(items)).all().map((r) => r.id);
  const gifticonIds = db.select({ id: gifticons.id }).from(gifticons).where(old(gifticons)).all().map((r) => r.id);
  purgeLists(db, listIds);
  purgeItems(db, itemIds);
  purgeGifticons(db, gifticonIds, uploadsDir);
  // 지운 후보(할 일은 남아 있는 것)
  const candIds = db.select({ id: candidates.id }).from(candidates).where(old(candidates)).all().map((r) => r.id);
  if (candIds.length > 0) {
    db.transaction(() => {
      db.delete(candidateChecks).where(inArray(candidateChecks.candidateId, candIds)).run();
      db.delete(candidates).where(inArray(candidates.id, candIds)).run();
    });
  }
  return listIds.length + itemIds.length + gifticonIds.length + candIds.length;
}

