// 작성 중인 값은 화면 컴포넌트 밖(sessionStorage)에 둔다. 폴드를 접었다 펴서
// 배치가 바뀌고 컴포넌트가 다시 만들어져도 남는다(계획서 7.2절).
import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'draft:';

function read<T>(key: string): T | undefined {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw == null ? undefined : (JSON.parse(raw) as T);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // 저장소가 가득 찼거나 막혀 있으면 메모리에만 둔다.
  }
}

export function clearDraft(key: string) {
  try {
    sessionStorage.removeItem(PREFIX + key);
  } catch {
    // 무시
  }
}

/** 화면 밖에서 저장소의 값을 읽고 쓴다(저장이 끝났을 때 화면이 이미 닫혀 있어도 기록되게). */
export const readDraft = read;
export const saveDraft = write;

/** 방금 닫힌 화면. 폴드를 접었다 펴면 같은 화면이 곧바로 다시 만들어지므로, 그 경우와 새로 들어온 경우를 가린다. */
const lastClosed = { key: '', at: 0 };
const REMOUNT_MS = 1500;

/**
 * useState와 같지만 값이 sessionStorage에도 남는다.
 * discardOnEnter: 화면에 새로 들어왔을 때(폴드 전환이 아닐 때) 남아 있던 값을 버릴지 정한다.
 * 예전에 열었다 나간 화면의 낡은 값으로 최신 내용을 덮어쓰지 않게 한다.
 */
export function useDraft<T>(
  key: string,
  initial: T | (() => T),
  discardOnEnter?: (saved: T) => boolean,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = read<T>(key);
    const remount = lastClosed.key === key && Date.now() - lastClosed.at < REMOUNT_MS;
    if (saved !== undefined && (remount || !discardOnEnter?.(saved))) return saved;
    if (saved !== undefined) clearDraft(key);
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => () => {
    lastClosed.key = key;
    lastClosed.at = Date.now();
  }, [key]);
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        write(key, v);
        return v;
      });
    },
    [key],
  );
  return [value, set];
}
