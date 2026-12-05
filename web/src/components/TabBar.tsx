// Figma 컴포넌트 TabBar(3:143). 폭 700px 이상에서는 왼쪽 세로 메뉴가 된다(계획서 7.2절, Figma G1).
// 아이콘은 Figma와 같은 Feather 계열(lucide). 선 두께: 선택 2.2, 나머지 1.8.
import { CalendarDays, Ellipsis, FileText, Gift, Plus } from 'lucide-react';
import type { ComponentType } from 'react';
import { useLocation } from 'wouter';
import { useMe } from '../lib/data.ts';
import { go, pressPlus } from '../lib/nav.ts';

interface Tab {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  match: (loc: string) => boolean;
}

const MEMO: Tab = { href: '/', label: '메모', icon: FileText, match: (l) => l === '/' || /^\/(todo|shopping|memo)(\/|$)/.test(l) || /^\/new\/(todo|shopping|memo)$/.test(l) };
const CAL: Tab = { href: '/calendar', label: '캘린더', icon: CalendarDays, match: (l) => l.startsWith('/calendar') };
const GIFT: Tab = { href: '/gifticons', label: '기프티콘', icon: Gift, match: (l) => l.startsWith('/gifticons') || l === '/new/gifticon' };
const MORE: Tab = { href: '/more', label: '더보기', icon: Ellipsis, match: (l) => l.startsWith('/more') };

function TabLink({ tab, active, dot }: { tab: Tab; active: boolean; dot?: boolean }) {
  const Icon = tab.icon;
  return (
    <a
      href={tab.href}
      onClick={(e) => {
        e.preventDefault();
        go(tab.href, { replace: active });
      }}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] leading-[1.4] wide:min-h-[60px] wide:flex-none wide:text-[12px] ${
        active ? 'font-bold text-accent' : 'font-medium text-text-muted'
      }`}
    >
      <span className={`relative flex items-center justify-center wide:h-8 wide:w-14 wide:rounded-full ${active ? 'wide:bg-accent-soft' : ''}`}>
        <Icon size={24} strokeWidth={active ? 2.2 : 1.8} />
        {dot && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-danger wide:right-2" aria-label="새 활동 있음" />}
      </span>
      {tab.label}
    </a>
  );
}

export function TabBar() {
  const [location] = useLocation();
  const me = useMe();
  return (
    <nav
      aria-label="주 메뉴"
      className="flex shrink-0 items-center border-t border-border bg-surface px-(--space-8) pt-(--space-8) pb-[max(var(--space-8),env(safe-area-inset-bottom))] wide:w-[88px] wide:flex-col wide:items-stretch wide:justify-start wide:gap-(--space-16) wide:border-t-0 wide:border-r wide:px-(--space-12) wide:pt-[calc(56px+env(safe-area-inset-top))] wide:pb-0"
    >
      <TabLink tab={MEMO} active={MEMO.match(location)} />
      <TabLink tab={CAL} active={CAL.match(location)} />
      <div className="flex flex-1 items-center justify-center wide:order-first wide:flex-none wide:pb-(--space-16)">
        <button
          type="button"
          onClick={() => pressPlus(location)}
          aria-label="새 항목 작성"
          className="flex size-12 items-center justify-center rounded-full bg-accent text-on-accent wide:size-[52px] wide:rounded-md"
        >
          <Plus size={26} strokeWidth={2.2} />
        </button>
      </div>
      <TabLink tab={GIFT} active={GIFT.match(location)} />
      <TabLink tab={MORE} active={MORE.match(location)} dot={!!me?.hasUnreadActivity} />
    </nav>
  );
}
