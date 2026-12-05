// + 버튼 – 종류 선택(Figma B3)
import { ChevronRight, FileText, Gift, ShoppingCart, SquareCheck } from 'lucide-react';
import type { ComponentType } from 'react';
import { go, newSheet, useNewSheet } from '../lib/nav.ts';
import { BottomSheet } from './ui.tsx';

const OPTIONS: { to: string; label: string; desc: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> }[] = [
  { to: '/new/todo', label: '할 일', desc: '체크하며 끝내는 일. 마감일을 넣을 수 있어요', icon: SquareCheck },
  { to: '/new/shopping', label: '장보기', desc: '살 것과 수량', icon: ShoppingCart },
  { to: '/new/memo', label: '메모', desc: '제목과 본문이 있는 글', icon: FileText },
  { to: '/new/gifticon', label: '기프티콘', desc: '사진과 유효기간을 등록', icon: Gift },
];

export function NewSheet() {
  const open = useNewSheet();
  const close = () => newSheet.set(false);
  return (
    <BottomSheet open={open} onClose={close} title="무엇을 추가할까요?">
      {OPTIONS.map(({ to, label, desc, icon: Icon }) => (
        <button
          key={to}
          type="button"
          onClick={() => {
            close();
            go(to);
          }}
          className="flex items-center gap-(--space-12) py-(--space-12) text-left"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Icon size={22} strokeWidth={1.8} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
            <span className="text-[16px] font-medium">{label}</span>
            <span className="text-[13px] text-text-muted">{desc}</span>
          </span>
          <ChevronRight size={20} aria-hidden className="text-text-muted" />
        </button>
      ))}
    </BottomSheet>
  );
}
