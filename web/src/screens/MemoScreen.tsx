// 메모 탭. 뼈대 단계: 칩 전환과, 동기화가 끝까지 도는지 볼 수 있는 최소한의 할 일 목록만 있다.
// 2단계에서 Figma B1·B2(할 일), C1·C2(장보기), D0(메모) 시안대로 다시 만든다.
import { Check } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { isArchived } from '@memo/shared';
import type { SyncItem } from '@memo/shared';
import { Placeholder, Screen } from '../components/Screen.tsx';
import { createItem, patchItem, useData, useMe } from '../lib/data.ts';

const CHIPS = ['전체', '할 일', '장보기', '메모'] as const;
type Chip = (typeof CHIPS)[number];

function TodoRow({ item, userId }: { item: SyncItem; userId: string }) {
  return (
    <li className="flex min-h-13 items-center gap-(--space-12) border-b border-border px-(--space-16) last:border-b-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={`${item.title} 완료`}
        className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${
          item.done ? 'border-accent bg-accent text-on-accent' : 'border-border'
        }`}
        onClick={() => void patchItem(item.id, { done: !item.done }, userId).catch(() => {})}
      >
        {item.done && <Check size={14} strokeWidth={3} />}
      </button>
      <span className={`min-w-0 flex-1 truncate text-[16px] ${item.done ? 'text-text-muted line-through' : ''}`}>
        {item.title}
      </span>
    </li>
  );
}

function TodoList() {
  const data = useData();
  const me = useMe();
  const [title, setTitle] = useState('');
  if (!me) return null;
  const userId = me.me.id;
  const now = Date.now();
  const todos = Object.values(data.items)
    .filter((i) => i.type === 'todo' && !isArchived(i.doneAt, now))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.createdAt - a.createdAt);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle('');
    void createItem({ type: 'todo', title: t, userId }).catch(() => setTitle(t));
  };

  return (
    <>
      <form onSubmit={submit} className="mb-(--space-12)">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="할 일 추가"
          aria-label="할 일 추가"
          maxLength={200}
          enterKeyHint="done"
          className="h-12 w-full rounded-md border border-border bg-surface px-(--space-16) text-[16px] outline-none placeholder:text-text-muted focus:border-accent"
        />
      </form>
      {todos.length === 0 ? (
        <p className="py-(--space-24) text-center text-[14px] text-text-muted">할 일이 없어요</p>
      ) : (
        <ul className="overflow-hidden rounded-md bg-surface">
          {todos.map((i) => (
            <TodoRow key={i.id} item={i} userId={userId} />
          ))}
        </ul>
      )}
    </>
  );
}

export function MemoScreen() {
  const [chip, setChip] = useState<Chip>('할 일');
  return (
    <Screen title="메모">
      <div className="mb-(--space-16) flex gap-(--space-8)" role="tablist">
        {CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={chip === c}
            className={`h-9 rounded-full px-(--space-16) text-[14px] font-medium ${
              chip === c ? 'bg-accent text-on-accent' : 'bg-surface-sunken text-text-muted'
            }`}
            onClick={() => setChip(c)}
          >
            {c}
          </button>
        ))}
      </div>
      {chip === '할 일' ? <TodoList /> : <Placeholder>{chip} 화면은 2단계에서 만듭니다</Placeholder>}
    </Screen>
  );
}
