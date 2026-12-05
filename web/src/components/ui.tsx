// 화면들이 같이 쓰는 작은 부품. 값은 모두 토큰(계획서 9.1절)으로만 쓴다.
import { Check, ChevronLeft, Ellipsis, X } from 'lucide-react';
import { linkify } from '@memo/shared';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { dismiss, onToasts } from '../lib/toast.ts';
import type { ToastMessage } from '../lib/toast.ts';
import { usePeople } from '../lib/users.ts';

/** Figma Chip(3:165). 위쪽 전환, 날짜 빠른 선택, 후보 종류. */
export function Chip({ active, children, onClick }: { active: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex min-h-8 shrink-0 items-center rounded-full px-[14px] py-[6px] text-[14px] leading-[1.4] ${
        active ? 'bg-text font-bold text-surface' : 'bg-surface-sunken font-medium text-text-muted'
      }`}
    >
      {children}
    </button>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-[13px] font-bold leading-[1.4] text-text-muted">{children}</h2>
      {right}
    </div>
  );
}

/** 흰 행을 1px 구분선으로 잇는 둥근 묶음(Figma B1의 pinned/open/done). */
export function RowGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-px overflow-hidden rounded-md bg-border">{children}</div>;
}

/** 22px 둥근 체크박스(ListRow). 누르는 영역은 44px. */
export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className="-m-[11px] flex size-11 shrink-0 items-center justify-center"
    >
      <span
        className={`flex size-[22px] items-center justify-center rounded-[7px] ${
          checked ? 'bg-accent text-on-accent' : 'border-2 border-border bg-surface'
        }`}
      >
        {checked && <Check size={14} strokeWidth={3} />}
      </span>
    </button>
  );
}

/** 작성자 색 점 8px */
export function AuthorDot({ userId }: { userId: string | null | undefined }) {
  const people = usePeople();
  return <span aria-label={people.name(userId)} className="size-2 shrink-0 rounded-full" style={{ background: people.color(userId) }} />;
}

/** 이름 첫 글자 아바타 */
export function Avatar({ userId, size = 32 }: { userId: string | null | undefined; size?: number }) {
  const people = usePeople();
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-on-accent"
      style={{ background: people.color(userId), width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {people.initial(userId)}
    </span>
  );
}

/** 탭 화면의 큰 제목(26px)과 오른쪽 버튼 */
export function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <header className="flex items-center px-(--space-20) py-(--space-8) pt-[calc(var(--space-20)+env(safe-area-inset-top))]">
      <h1 className="flex-1 text-[26px] font-bold leading-[1.4]">{title}</h1>
      {right}
    </header>
  );
}

export function IconButton({ label, onClick, children, className = '' }: { label: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={`-m-[10px] flex size-11 items-center justify-center text-text ${className}`}>
      {children}
    </button>
  );
}

/** 상세 화면 위쪽: 뒤로(‹)와 제목, 오른쪽 메뉴 */
export function BackBar({ title, onBack, onMenu, right }: { title?: string; onBack: () => void; onMenu?: () => void; right?: ReactNode }) {
  return (
    <header className="flex min-h-14 items-center gap-(--space-12) px-(--space-20) pt-[calc(var(--space-12)+env(safe-area-inset-top))] pb-(--space-8)">
      <IconButton label="뒤로" onClick={onBack}>
        <ChevronLeft size={24} strokeWidth={2} />
      </IconButton>
      <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold leading-[1.4]">{title}</h1>
      {right}
      {onMenu && (
        <IconButton label="메뉴" onClick={onMenu}>
          <Ellipsis size={24} strokeWidth={2.5} />
        </IconButton>
      )}
    </header>
  );
}

/** 작성 화면 위쪽: 취소 / 제목 / 저장 */
export function EditBar({ title, onCancel, onSave, saveLabel = '저장', saveDisabled }: {
  title: string; onCancel: () => void; onSave?: () => void; saveLabel?: string; saveDisabled?: boolean;
}) {
  return (
    <header className="grid min-h-14 grid-cols-[1fr_auto_1fr] items-center px-(--space-20) pt-[calc(var(--space-12)+env(safe-area-inset-top))] pb-(--space-8)">
      <button type="button" onClick={onCancel} className="-ml-2 min-h-11 justify-self-start px-2 text-[16px] text-text-muted">
        취소
      </button>
      <h1 className="text-[17px] font-bold">{title}</h1>
      {onSave ? (
        <button
          type="button"
          onClick={onSave}
          disabled={saveDisabled}
          className="-mr-2 min-h-11 justify-self-end px-2 text-[16px] font-bold text-accent disabled:text-text-muted disabled:opacity-60"
        >
          {saveLabel}
        </button>
      ) : (
        <span />
      )}
    </header>
  );
}

/** 하단 시트(Figma B3). 바깥을 누르면 닫힌다. */
export function BottomSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center wide:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="닫기" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[85%] w-full max-w-[480px] flex-col gap-(--space-8) overflow-y-auto rounded-t-lg bg-surface px-(--space-20) pt-(--space-12) pb-[calc(var(--space-24)+env(safe-area-inset-bottom))] wide:rounded-lg wide:pb-(--space-24)">
        <span aria-hidden className="mx-auto h-[5px] w-9 shrink-0 rounded-[3px] bg-border wide:hidden" />
        {title && <p className="text-[18px] font-bold leading-[1.4]">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export interface SheetAction {
  label: string;
  danger?: boolean;
  run: () => void;
}

/** ⋯ 메뉴: 행동 목록 시트 */
export function ActionSheet({ open, onClose, actions }: { open: boolean; onClose: () => void; actions: SheetAction[] }) {
  return (
    <BottomSheet open={open} onClose={onClose}>
      <ul className="flex flex-col">
        {actions.map((a) => (
          <li key={a.label}>
            <button
              type="button"
              className={`min-h-13 w-full text-left text-[16px] ${a.danger ? 'text-danger' : 'text-text'}`}
              onClick={() => {
                onClose();
                a.run();
              }}
            >
              {a.label}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}

/** 켜고 끄는 스위치 */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-border'}`}
    >
      <span className={`absolute top-[3px] size-5 rounded-full bg-surface shadow-sm transition-[left] ${on ? 'left-[21px]' : 'left-[3px]'}`} />
    </button>
  );
}

/**
 * 날짜 고르기. 보이는 것은 children(배지 등)이고, 그 위에 투명한 날짜 입력을 덮어 기기 날짜 선택기를 연다.
 * iOS Safari와 Android Chrome 모두 이 방식으로 선택기가 뜬다.
 */
export function DatePick({ value, onChange, children, label }: { value: string | null; onChange: (v: string) => void; children: ReactNode; label: string }) {
  return (
    <label className="relative inline-flex cursor-pointer">
      {children}
      <input
        type="date"
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

/** 글 안의 http(s) 주소만 링크로(계획서 8.9절) */
export function LinkText({ text, className = '' }: { text: string; className?: string }) {
  return (
    <p className={`whitespace-pre-wrap break-words ${className}`}>
      {linkify(text).map((p, i) =>
        p.type === 'text' ? (
          <span key={i}>{p.value}</span>
        ) : (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
            {p.label}
          </a>
        ),
      )}
    </p>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-(--space-4) rounded-md border border-dashed border-border px-(--space-16) py-(--space-24) text-center">
      <p className="text-[15px] font-medium text-text">{title}</p>
      {hint && <p className="text-[13px] text-text-muted">{hint}</p>}
    </div>
  );
}

/** 빠른 추가 입력창(B1, C2): 엔터로 추가, 포커스 유지 */
export function QuickAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form
      className="flex items-center gap-(--space-8) rounded-md border border-border bg-surface px-(--space-16) py-(--space-12)"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        setText('');
        onAdd(t);
      }}
    >
      <span aria-hidden className="text-text-muted">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        enterKeyHint="done"
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[15px] leading-[1.4] outline-none placeholder:text-text-muted"
      />
    </form>
  );
}

/** 화면 아래 알림(저장 실패, 되돌리기). 탭바 위에 뜬다. */
export function Toaster() {
  const [list, setList] = useState<ToastMessage[]>([]);
  const [left, setLeft] = useState(0);
  useEffect(() => onToasts(setList), []);
  const msg = list[0];
  useEffect(() => {
    if (!msg?.action) return;
    const end = Date.now() + msg.durationMs;
    setLeft(Math.ceil(msg.durationMs / 1000));
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    return () => clearInterval(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-50 flex justify-center px-(--space-16) wide:bottom-(--space-24)">
      <div role="status" className="pointer-events-auto flex w-full max-w-[480px] items-center gap-(--space-12) rounded-md bg-text px-(--space-16) py-(--space-12) text-[14px] text-surface">
        <span className="flex-1">{msg.text}</span>
        {msg.action ? (
          <button
            type="button"
            className="min-h-8 font-bold"
            onClick={() => {
              msg.action!.run();
              dismiss(msg.id);
            }}
          >
            {msg.action.label} ({left})
          </button>
        ) : (
          <button type="button" aria-label="닫기" className="-m-2 p-2" onClick={() => dismiss(msg.id)}>
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
