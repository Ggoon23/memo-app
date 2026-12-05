// 계획서 8.6절: 활동 기록. 묶는 규칙은 shared의 decideGrouping을 쓴다.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import { buildSummary, decideGrouping } from '@memo/shared';
import type { ActivityInput } from '@memo/shared';
import type { Db } from './db/index.ts';
import { activity } from './db/schema.ts';
import type { Hub } from './hub.ts';

export interface ActivityListener {
  /** 활동이 새로 생기거나 묶였을 때 */
  recorded(actorId: string, activityId: string): void;
  /** 되돌리기로 활동이 지워졌을 때 */
  cancelled(activityId: string): void;
}

export class ActivityLog {
  private listener: ActivityListener | null = null;

  constructor(
    private readonly db: Db,
    private readonly hub: Hub,
    private readonly now: () => number,
  ) {}

  setListener(listener: ActivityListener) {
    this.listener = listener;
  }

  /** 기록하고 그 행의 id를 돌려준다. exceptConnId에는 신호를 보내지 않는다. */
  record(input: ActivityInput, exceptConnId?: string | null): string {
    const t = this.now();
    const last = this.db
      .select()
      .from(activity)
      .where(eq(activity.actorId, input.actorId))
      .orderBy(desc(activity.updatedAt))
      .limit(1)
      .get();
    const decision = decideGrouping(last, input, t);
    let id: string;
    if (decision.kind === 'new' || !last) {
      id = randomUUID();
      this.db.insert(activity).values({
        id,
        actorId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        parentId: input.parentId,
        summary: buildSummary(input),
        count: 1,
        createdAt: t,
        updatedAt: t,
      }).run();
    } else {
      id = last.id;
      const patch: Partial<typeof activity.$inferInsert> = { updatedAt: t };
      if (decision.kind === 'merge') {
        patch.count = decision.count;
        patch.summary = decision.summary;
      }
      this.db.update(activity).set(patch).where(eq(activity.id, id)).run();
    }
    this.hub.broadcast(['activity'], exceptConnId);
    this.listener?.recorded(input.actorId, id);
    return id;
  }

  /**
   * 되돌리기(예: 기프티콘 사용 완료 되돌리기). 그 사람의 같은 행동 기록 중 가장 최근 것이
   * withinMs 안이면 지운다. 묶인 행이면 count만 줄인다.
   */
  cancel(actorId: string, action: string, entityId: string, withinMs: number): boolean {
    const t = this.now();
    const row = this.db
      .select()
      .from(activity)
      .where(and(eq(activity.actorId, actorId), eq(activity.action, action), eq(activity.entityId, entityId)))
      .orderBy(desc(activity.updatedAt))
      .limit(1)
      .get();
    if (!row || t - row.updatedAt > withinMs) return false;
    if (row.count > 1) {
      this.db.update(activity).set({ count: row.count - 1 }).where(eq(activity.id, row.id)).run();
    } else {
      this.db.delete(activity).where(eq(activity.id, row.id)).run();
      this.listener?.cancelled(row.id);
    }
    this.hub.broadcast(['activity']);
    return true;
  }

  /** 정리 작업: 30일 지난 기록을 지운다(계획서 8.6절). */
  purgeOlderThan(cutoff: number): number {
    return this.db.delete(activity).where(lt(activity.updatedAt, cutoff)).run().changes;
  }
}
