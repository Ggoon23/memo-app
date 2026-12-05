// 서버 호출. 401이면 기기 캐시를 지우고 /invite로 보낸다(계획서 5.3절).
import { clearLocal } from './local.ts';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(`API ${status}${code ? ` ${code}` : ''}`);
  }
}

let connId: string | null = null;
/** SSE 연결 id. 변경 요청에 붙이면 서버가 내 연결에는 신호를 보내지 않는다(5.2절 15번). */
export function setConnId(id: string | null) {
  connId = id;
}

let leaving = false;
export async function goInvite() {
  if (leaving) return;
  leaving = true;
  await clearLocal().catch(() => {});
  location.replace('/invite');
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown; form?: FormData }): Promise<T> {
  const method = init?.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && connId) headers['X-Conn-Id'] = connId;
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    // multipart는 브라우저가 Content-Type(경계 포함)을 정한다.
    body: init?.form ?? (init?.body === undefined ? undefined : JSON.stringify(init.body)),
  });
  if (res.status === 401) {
    void goInvite();
    throw new ApiError(401);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, data?.error);
  }
  return (await res.json()) as T;
}

/** fetch 자체가 실패했는지(오프라인, 서버 꺼짐) */
export function isNetworkError(e: unknown): boolean {
  return !(e instanceof ApiError);
}
