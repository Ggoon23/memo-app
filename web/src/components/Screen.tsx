import type { ReactNode } from 'react';

/** 화면 공통 틀: 큰 제목과 본문. 위쪽 안전 영역을 비운다. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col px-(--space-16) pb-(--space-24) pt-[calc(var(--space-20)+env(safe-area-inset-top))]">
      <h1 className="mb-(--space-16) text-[26px] font-bold">{title}</h1>
      {children}
    </div>
  );
}

/** 아직 만들지 않은 화면에 두는 자리 표시 */
export function Placeholder({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-(--space-24) text-center text-[14px] text-text-muted">
      {children}
    </div>
  );
}
