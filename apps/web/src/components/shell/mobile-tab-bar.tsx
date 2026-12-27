'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn, Icon } from '@company-brain/design-system';

import { useQueueCounts } from './use-queue-counts';

type Tab = { label: string; icon: string; href?: string; match?: (path: string) => boolean; onClick?: () => void; badge?: number };

/**
 * The phone's main navigation, at the bottom where a thumb reaches: Home, Inbox, Chat, Search and More
 * (everything else, in the sidebar sheet). Hidden from md up, where the sidebar is shown.
 */
export function MobileTabBar({ onSearch, onMore, hidden }: { onSearch: () => void; onMore: () => void; hidden: boolean }) {
  const pathname = usePathname() ?? '/';
  const counts = useQueueCounts(true, pathname);
  const tabs: Tab[] = [
    { label: 'Home', icon: 'home', href: '/', match: (p) => p === '/' },
    { label: 'Inbox', icon: 'inbox', href: '/work/inbox', match: (p) => p.startsWith('/work/inbox') || p.startsWith('/work/reviews') || p.startsWith('/work/drafts'), badge: counts?.inbox },
    { label: 'Chat', icon: 'forum', href: '/communication', match: (p) => p.startsWith('/communication') },
    { label: 'Search', icon: 'search', onClick: onSearch },
    { label: 'More', icon: 'menu', onClick: onMore },
  ];

  return (
    <nav
      aria-label="Main"
      data-hidden={hidden ? '' : undefined}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-safe backdrop-blur supports-[backdrop-filter]:bg-background/85 data-[hidden]:hidden md:hidden"
    >
      <ul className="grid h-14 grid-cols-5">
        {tabs.map((t) => {
          const active = t.match?.(pathname) ?? false;
          const inner = (
            <>
              <span className="relative">
                <Icon name={t.icon} size={22} className={cn(active && 'text-primary')} />
                {!!t.badge && (
                  <span className="absolute -right-2.5 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-2xs font-semibold leading-4 text-primary-foreground">
                    {t.badge > 99 ? '99+' : t.badge}
                  </span>
                )}
              </span>
              <span className={cn('text-2xs font-medium', active ? 'text-primary' : 'text-muted-foreground')}>{t.label}</span>
            </>
          );
          const cls = 'flex h-full w-full flex-col items-center justify-center gap-0.5 text-body outline-none focus-visible:bg-accent active:bg-accent';
          return (
            <li key={t.label}>
              {t.href ? (
                <Link
                  href={t.href}
                  aria-current={active ? 'page' : undefined}
                  aria-label={t.badge ? `${t.label}, ${t.badge} new` : undefined}
                  className={cls}
                >
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={t.onClick} className={cls}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
