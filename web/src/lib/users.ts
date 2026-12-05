// 사람 표시: 작성자 색 점, 아바타 글자, 이름. 색은 boot.ts가 id 순서로 --color-user-a/b에 넣는다.
import type { MeResponse, UserInfo } from '@memo/shared';
import { useMe } from './data.ts';

export interface People {
  me: UserInfo | null;
  partner: UserInfo | null;
  /** 사용자 id → 'var(--color-user-a)' 같은 CSS 색 */
  color: (userId: string | null | undefined) => string;
  name: (userId: string | null | undefined) => string;
  initial: (userId: string | null | undefined) => string;
}

export function peopleOf(me: MeResponse | undefined): People {
  const users = [me?.me, me?.partner].filter((u): u is UserInfo => u != null).sort((a, b) => a.id.localeCompare(b.id));
  const find = (id: string | null | undefined) => users.find((u) => u.id === id);
  return {
    me: me?.me ?? null,
    partner: me?.partner ?? null,
    color: (id) => {
      const i = users.findIndex((u) => u.id === id);
      return i === 0 ? 'var(--color-user-a)' : i === 1 ? 'var(--color-user-b)' : 'var(--color-border)';
    },
    name: (id) => find(id)?.name ?? '알 수 없음',
    initial: (id) => Array.from(find(id)?.name ?? '?')[0] ?? '?',
  };
}

export function usePeople(): People {
  return peopleOf(useMe());
}
