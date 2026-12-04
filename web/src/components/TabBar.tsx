// Figma 컴포넌트 TabBar(3:143). 폭 700px 이상에서는 왼쪽 세로 메뉴가 된다(계획서 7.2절).
import { CalendarDays, Ellipsis, Gift, NotebookText, Plus } from 'lucide-react';
import type { ComponentType } from 'react';
import { Link, useLocation } from 'wouter';
import { useMe } from '../lib/data.ts';

interface Tab {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
}

const LEFT: Tab[] = [
  { href: '/', label: '메모', icon: NotebookText },
  { href: '/calendar', label: '캘린더', icon: CalendarDays },
];
const RIGHT: Tab[] = [
  { href: '/gifticons', label: '기프티콘', icon: Gift },
  { href: '/more', label: '더보기', icon: Ellipsis },
];

function TabLink({ tab, active, dot }: { tab: Tab; active: boolean; dot?: boolean }) {
  const Icon = tab.icon;
  return (
    <Link
      href={tab.href}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] wide:min-h-16 wide:flex-none ${
        active ? 'font-bold text-accent' : 'text-text-muted'
      }`}
    >
      <span className="relative">
        <Icon size={24} strokeWidth={active ? 2.25 : 1.75} />
        {dot && (
          <span className="absolute -right-1 -top-0.5 size-2 rounded-full bg-danger" aria-label="새 활동 있음" />
        )}
      </span>
      {tab.label}
    </Link>
  );
}

export function TabBar() {
  const [location] = useLocation();
  const me = useMe();
  const isActive = (href: string) => (href === '/' ? location === '/' : location.startsWith(href));

  return (
    <nav
      aria-label="주 메뉴"
      className="flex shrink-0 items-stretch border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] wide:w-20 wide:flex-col wide:justify-start wide:gap-(--space-8) wide:border-r wide:border-t-0 wide:pb-0 wide:pt-[calc(var(--space-16)+env(safe-area-inset-top))]"
    >
      {LEFT.map((t) => (
        <TabLink key={t.href} tab={t} active={isActive(t.href)} />
      ))}
      <div className="flex flex-1 items-center justify-center wide:order-first wide:flex-none wide:pb-(--space-8)">
        <Link
          href="/new"
          aria-label="새 항목 작성"
          className="flex size-12 items-center justify-center rounded-full bg-accent text-on-accent"
        >
          <Plus size={26} strokeWidth={2.25} />
        </Link>
      </div>
      {RIGHT.map((t) => (
        <TabLink key={t.href} tab={t} active={isActive(t.href)} dot={t.href === '/more' && !!me?.hasUnreadActivity} />
      ))}
    </nav>
  );
}
