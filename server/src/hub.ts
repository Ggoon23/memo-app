// 계획서 6.3절: SSE 신호. 데이터는 싣지 않고 바뀐 종류만 알린다.
import type { ChangeTopic } from '@memo/shared';

interface Connection {
  userId: string;
  send: (data: string) => void;
}

export class Hub {
  private readonly connections = new Map<string, Connection>();
  /** 같은 항목이 계속 바뀔 때 신호를 줄이기 위한 기록(계획서 5.2절 17번) */
  private readonly lastSent = new Map<string, number>();
  private readonly pending = new Map<string, { timer: ReturnType<typeof setTimeout>; except: string | null }>();

  add(connId: string, userId: string, send: (data: string) => void): () => void {
    this.connections.set(connId, { userId, send });
    return () => this.connections.delete(connId);
  }

  get size(): number {
    return this.connections.size;
  }

  /** exceptConnId: 변경을 만든 연결. 그 연결에는 보내지 않는다(5.2절 15번). */
  broadcast(topics: ChangeTopic[], exceptConnId?: string | null): void {
    if (topics.length === 0) return;
    const data = JSON.stringify({ t: topics });
    for (const [id, conn] of this.connections) {
      if (id === exceptConnId) continue;
      try {
        conn.send(data);
      } catch {
        this.connections.delete(id);
      }
    }
  }

  /** 같은 key에 대해 minIntervalMs에 한 번만 보낸다. 마지막 변경은 놓치지 않는다. */
  broadcastThrottled(key: string, topics: ChangeTopic[], exceptConnId: string | null | undefined, minIntervalMs = 10_000): void {
    const now = Date.now();
    const last = this.lastSent.get(key) ?? 0;
    if (now - last >= minIntervalMs) {
      this.lastSent.set(key, now);
      this.broadcast(topics, exceptConnId);
      return;
    }
    const waiting = this.pending.get(key);
    if (waiting) {
      // 기다리는 동안 다른 연결도 바꿨으면 모두에게 보낸다(먼저 바꾼 쪽도 상대의 변경을 알아야 한다).
      if (waiting.except !== (exceptConnId ?? null)) waiting.except = null;
      return;
    }
    const entry = { except: exceptConnId ?? null, timer: setTimeout(() => {
      this.pending.delete(key);
      const t = Date.now();
      this.lastSent.set(key, t);
      this.broadcast(topics, entry.except);
      // 오래된 기록은 지운다(항목 수만큼 계속 쌓이지 않게).
      if (this.lastSent.size > 500) {
        for (const [k, at] of this.lastSent) if (t - at > 60_000) this.lastSent.delete(k);
      }
    }, minIntervalMs - (now - last)) };
    entry.timer.unref?.();
    this.pending.set(key, entry);
  }
}
