// 작성 중인 값은 화면 컴포넌트 밖(sessionStorage)에 둔다. 폴드를 접었다 펴서
// 배치가 바뀌고 컴포넌트가 다시 만들어져도 남는다(계획서 7.2절).
import { useCallback, useState } from 'react';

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

/** useState와 같지만 값이 sessionStorage에도 남는다. */
export function useDraft<T>(key: string, initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = read<T>(key);
    if (saved !== undefined) return saved;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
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
