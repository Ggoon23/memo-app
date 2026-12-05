// Figma 컴포넌트 ListRow(3:160), ShoppingListCard(16:761), MemoCard(24:711), GifticonCard(3:192), ActivityItem(6:361).
import { AlignLeft, Gift, Pin, ShoppingCart } from 'lucide-react';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import { AuthorDot, Avatar, Checkbox } from './ui.tsx';

const LONG_PRESS_MS = 500;

/** 길게 누르기. 손가락이 움직이면(스크롤) 취소한다. */
export function useLongPress(onLongPress?: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  if (!onLongPress) return { handlers: {}, firedRef: fired };
  return {
    firedRef: fired,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        clear();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLongPress();
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    },
  };
}

export function ListRow({
  title, done, onToggle, sub, subDanger, hint, quantity, authorId, onOpen, onLongPress, selected,
}: {
  title: string;
  done: boolean;
  onToggle: () => void;
  /** '12/8 (화) 마감' 같은 보조 문구 */
  sub?: string | null;
  subDanger?: boolean;
  /** '설명 · 후보 3' (상세 표시) */
  hint?: string | null;
  /** '×2' */
  quantity?: number;
  authorId: string;
  /** 있으면 행을 눌러 연다(상세가 있는 할 일만) */
  onOpen?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}) {
  const { handlers, firedRef } = useLongPress(onLongPress);
  const clickable = !!onOpen;
  return (
    <div
      {...handlers}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={() => {
        if (firedRef.current) return;
        onOpen?.();
      }}
      onKeyDown={(e) => clickable && e.key === 'Enter' && onOpen?.()}
      className={`flex min-h-14 select-none items-center gap-(--space-12) px-(--space-16) py-(--space-12) ${selected ? 'bg-accent-soft' : 'bg-surface'} ${clickable ? 'cursor-pointer' : ''}`}
    >
      <Checkbox checked={done} onChange={onToggle} label={`${title} ${done ? '완료 취소' : '완료'}`} />
      <div className="flex min-w-0 flex-1 flex-col leading-[1.4]">
        <p className={`break-words text-[15px] ${done ? 'text-text-muted line-through' : 'text-text'}`}>{title}</p>
        {sub && <p className={`text-[12px] ${subDanger ? 'font-medium text-danger' : 'text-text-muted'}`}>{sub}</p>}
        {hint && (
          <p className="flex items-center gap-(--space-4) text-[12px] font-medium text-accent">
            <AlignLeft size={12} strokeWidth={2.5} aria-hidden />
            {hint}
          </p>
        )}
      </div>
      {quantity != null && <span className="shrink-0 text-[13px] font-medium text-text-muted">×{quantity}</span>}
      <AuthorDot userId={authorId} />
    </div>
  );
}

export function ShoppingListCard({ title, dateLabel, preview, done, total, past, overdue, onOpen }: {
  title: string; dateLabel: string; preview: string; done: number; total: number; past?: boolean; overdue?: boolean; onOpen: () => void;
}) {
  const ratio = total === 0 ? 0 : done / total;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full flex-col gap-(--space-8) rounded-md border border-border bg-surface p-(--space-16) text-left ${past ? 'opacity-60' : ''}`}
    >
      <div className="flex w-full items-center gap-(--space-8)">
        <ShoppingCart size={18} strokeWidth={1.8} aria-hidden className={past ? 'text-text-muted' : 'text-text'} />
        <p className="min-w-0 flex-1 truncate text-[16px] font-bold leading-[1.4]">{title}</p>
        <span
          className={`shrink-0 rounded-full px-(--space-8) py-[2px] text-[12px] font-bold leading-[1.4] ${
            overdue ? 'bg-warn-bg text-danger' : past ? 'bg-surface-sunken text-text-muted' : 'bg-accent-soft text-accent'
          }`}
        >
          {dateLabel}
        </span>
      </div>
      {preview && <p className="w-full text-[13px] leading-[1.4] text-text-muted">{preview}</p>}
      <div className="flex w-full items-center gap-(--space-8)">
        <div className="relative h-1.5 flex-1 overflow-hidden rounded-[3px] bg-surface-sunken">
          <div className="absolute inset-y-0 left-0 rounded-[3px] bg-accent" style={{ width: `${ratio * 100}%` }} />
        </div>
        <span className="shrink-0 text-[12px] font-medium text-text-muted">
          {done}/{total}
        </span>
      </div>
    </button>
  );
}

export function MemoCard({ title, preview, footer, pinned, authorId, onOpen, selected }: {
  title: string; preview: string; footer: string; pinned: boolean; authorId: string; onOpen: () => void; selected?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full flex-col gap-[6px] rounded-md border p-(--space-16) text-left ${selected ? 'border-accent bg-accent-soft' : 'border-border bg-surface'}`}
    >
      <div className="flex w-full items-center gap-(--space-8)">
        <p className="min-w-0 flex-1 truncate text-[16px] font-bold leading-[1.45]">{title || '제목 없음'}</p>
        {pinned && <Pin size={16} strokeWidth={1.8} aria-label="고정됨" className="shrink-0 text-accent" />}
      </div>
      {preview && <p className="line-clamp-2 w-full text-[14px] leading-[1.45] text-text-muted">{preview}</p>}
      <div className="flex items-center gap-[6px] pt-(--space-4)">
        <AuthorDot userId={authorId} />
        <span className="text-[12px] leading-[1.45] text-text-muted">{footer}</span>
      </div>
    </button>
  );
}

export function GifticonThumb({ thumbName, size = 64 }: { thumbName: string | null; size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-surface-sunken text-text-muted" style={{ width: size, height: size }}>
      {thumbName ? (
        <img src={`/files/${thumbName}`} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
      ) : (
        <Gift size={26} strokeWidth={1.8} aria-hidden />
      )}
    </span>
  );
}

export function GifticonCard({ brand, name, until, dday, soon, faded, thumbName, onOpen, trailing }: {
  brand: string; name: string; until: string; dday: string; soon: boolean; faded?: boolean; thumbName: string | null; onOpen: () => void; trailing?: ReactNode;
}) {
  return (
    <div
      className={`flex w-full items-center gap-(--space-12) rounded-md bg-surface p-(--space-12) ${
        soon ? 'border-[1.5px] border-warn-text' : 'border border-border'
      } ${faded ? 'opacity-60' : ''}`}
    >
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-(--space-12) text-left">
        <GifticonThumb thumbName={thumbName} />
        <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
          <span className="truncate text-[12px] font-medium text-text-muted">{brand}</span>
          <span className="break-words text-[15px] font-medium text-text">{name}</span>
          <span className="text-[12px] text-text-muted">{until}</span>
        </span>
        <span
          className={`shrink-0 rounded-full px-[10px] py-(--space-4) text-[13px] font-bold leading-[1.4] ${
            soon ? 'bg-warn-bg text-warn-text' : 'bg-surface-sunken text-text-muted'
          }`}
        >
          {dday}
        </span>
      </button>
      {trailing}
    </div>
  );
}

export function ActivityItem({ actorId, head, sub, unread, onOpen }: { actorId: string; head: string; sub: string; unread?: boolean; onOpen?: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      className="flex w-full items-center gap-(--space-12) bg-surface px-(--space-16) py-(--space-12) text-left"
    >
      <Avatar userId={actorId} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
        <span className="break-words text-[14px] text-text">{head}</span>
        <span className="truncate text-[12px] text-text-muted">{sub}</span>
      </span>
      {unread && <span aria-label="새 활동" className="size-2 shrink-0 rounded-full bg-danger" />}
    </button>
  );
}
