'use client';

import { useEffect, useState } from 'react';
import Link, { usePathname } from '@/lib/nav';
import { cn, Icon, Popover, PopoverContent, PopoverTrigger } from '@company-brain/design-system';

import {
  activeHref,
  activePanelHref,
  moduleNav,
  panelLinks,
  sectionLanding,
  type NavItem,
  type PanelLink,
  type PanelSection,
} from './nav';
import { useQueueCounts } from './use-queue-counts';
import { useArrangedNav, useNavChoice } from './nav-choice';

const OPEN_KEY = 'cb.nav.open';

function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

type Counts = ReturnType<typeof useQueueCounts>;

function Count({ value }: { value?: number }) {
  if (!value) return null;
  return (
    <>
      <span aria-hidden="true" className="text-xs tabular-nums text-sidebar-muted">{value}</span>
      <span className="sr-only">, {value} waiting</span>
    </>
  );
}

function PageLink({ link, active, counts, onNavigate }: { link: PanelLink; active: boolean; counts: Counts; onNavigate?: () => void }) {
  return (
    <li>
      <Link
        href={link.href}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex h-8 items-center gap-2.5 rounded-md pl-9 pr-2.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
          active
            ? 'bg-sidebar-accent font-medium text-sidebar-foreground-active'
            : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground-active',
        )}
      >
        <span className="flex-1 truncate">{link.label}</span>
        <Count value={link.badge && counts ? counts[link.badge] : undefined} />
      </Link>
    </li>
  );
}

/** A module's pages, with the small section headings the panel uses. */
function ModulePages({
  sections,
  active,
  counts,
  onNavigate,
  flyout = false,
}: {
  sections: PanelSection[];
  active?: string;
  counts: Counts;
  onNavigate?: () => void;
  flyout?: boolean;
}) {
  return (
    <div className={cn(flyout ? 'space-y-2' : 'mb-1 mt-0.5 space-y-1.5')}>
      {sections.map((s, i) => {
        const links = [...(s.links ?? []), ...(s.groups ?? []).flatMap((g) => g.links)];
        return (
          <div key={i}>
            {s.label && <p className={cn('pb-1 pt-1.5 text-2xs font-medium uppercase tracking-wide text-sidebar-muted', flyout ? 'px-2.5' : 'pl-9')}>{s.label}</p>}
            <ul className="space-y-0.5">
              {links.map((l) =>
                flyout ? (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      onClick={onNavigate}
                      aria-current={active === l.href ? 'page' : undefined}
                      className={cn(
                        'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                        active === l.href ? 'bg-accent font-medium text-foreground' : 'text-body hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Icon name={l.icon} size={16} className="text-muted-foreground" />
                      <span className="flex-1 truncate">{l.label}</span>
                      <Count value={l.badge && counts ? counts[l.badge] : undefined} />
                    </Link>
                  </li>
                ) : (
                  <PageLink key={l.href} link={l} active={active === l.href} counts={counts} onNavigate={onNavigate} />
                ),
              )}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

const rowClass = (isActive: boolean) =>
  cn(
    'flex h-9 items-center gap-3 rounded-lg text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary',
    isActive ? 'text-sidebar-foreground-active' : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground-active',
  );

/** Collapsed: the module's icon, with its pages in a flyout on hover or click. */
function CollapsedModule({ item, isActive, active, counts }: { item: NavItem; isActive: boolean; active?: string; counts: Counts }) {
  const [open, setOpen] = useState(false);
  const sections = moduleNav[item.id] ?? [];
  return (
    <li onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Link
            href={sectionLanding(item)}
            aria-current={isActive ? 'page' : undefined}
            className={cn(rowClass(isActive), 'justify-center', isActive && 'bg-sidebar-accent')}
          >
            <Icon name={item.icon} size={20} filled={isActive} />
            <span className="sr-only">{item.label}</span>
          </Link>
        </PopoverTrigger>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={6}
          className="w-56 p-1.5"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
        >
          <p className="px-2.5 pb-1 pt-1 text-sm font-semibold text-foreground">{item.label}</p>
          <ModulePages sections={sections} active={active} counts={counts} onNavigate={() => setOpen(false)} flyout />
        </PopoverContent>
      </Popover>
    </li>
  );
}

/**
 * The classic sidebar's navigation, also used in the mobile sheet: every module, each opening to show
 * its own pages (the same lists the rail's panel shows, from `moduleNav`). The module you are in opens
 * by itself; others stay as you left them.
 */
export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname() ?? '/';
  const current = activeHref(pathname);
  const counts = useQueueCounts(true, pathname);
  const [open, setOpen] = useState<string[]>([]);
  const { groups, more, ready } = useArrangedNav();
  const { openCustomise } = useNavChoice();
  const moreOpen = open.includes('more') || more.some((i) => i.href === current);

  useEffect(() => setOpen(readOpen()), []);

  const toggle = (id: string, isOpen: boolean) => {
    setOpen((prev) => {
      const next = isOpen ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* private mode: keep it for this visit only */
      }
      return next;
    });
  };

  return (
    <nav aria-label="Main" className={cn('flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-2.5', !ready && 'invisible')}>
      {groups.map((group, gi) => (
        <div key={gi} className={cn(gi > 0 && 'mt-3 border-t border-sidebar-border pt-3')}>
          {group.label && !collapsed && <p className="mb-1.5 px-3 text-xs font-medium text-sidebar-muted">{group.label}</p>}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const isActive = item.href === current;
              const sections = moduleNav[item.id] ?? [];
              const activeLink = isActive ? activePanelHref(sections, pathname) : undefined;
              if (collapsed) return <CollapsedModule key={item.id} item={item} isActive={isActive} active={activeLink} counts={counts} />;

              const hasPages = panelLinks(sections).length > 1;
              // The module you are in is always open; it can't be folded away from under you.
              const isOpen = hasPages && (isActive || open.includes(item.id));
              const waiting = !isOpen && item.id === 'work' && counts ? counts.inbox : undefined;
              return (
                <li key={item.id}>
                  <div className={cn(rowClass(isActive && !activeLink), 'pr-1', isActive && !activeLink && 'bg-sidebar-accent')}>
                    <Link
                      href={sectionLanding(item)}
                      onClick={onNavigate}
                      aria-current={isActive && !activeLink ? 'page' : undefined}
                      className="flex h-full min-w-0 flex-1 items-center gap-3 pl-3 focus-visible:outline-none"
                    >
                      <Icon name={item.icon} size={20} filled={isActive} />
                      <span className={cn('flex-1 truncate', isActive && 'text-sidebar-foreground-active')}>{item.label}</span>
                      <Count value={waiting} />
                    </Link>
                    {hasPages && !isActive && (
                      <button
                        type="button"
                        onClick={() => toggle(item.id, isOpen)}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'Show'} ${item.label} pages`}
                        className="flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Icon name="chevron_right" size={18} className={cn('transition-transform', isOpen && 'rotate-90')} />
                      </button>
                    )}
                  </div>
                  {isOpen && <ModulePages sections={sections} active={activeLink} counts={counts} onNavigate={onNavigate} />}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {/* Areas the person moved out of the way; shown only when there are some. */}
      <div className="mt-3 border-t border-sidebar-border pt-3">
        <ul className="space-y-0.5">
          {more.length > 0 && (
            <li>
              <button
                type="button"
                onClick={() => toggle('more', moreOpen)}
                aria-expanded={moreOpen}
                aria-label={collapsed ? `More areas, ${more.length}` : undefined}
                className={cn(rowClass(false), 'w-full', collapsed ? 'justify-center' : 'gap-3 pl-3')}
              >
                <Icon name="more_horiz" size={20} />
                {!collapsed && <span className="flex-1 truncate text-left">More</span>}
                {!collapsed && <Icon name="chevron_right" size={18} className={cn('mr-1 text-sidebar-muted transition-transform', moreOpen && 'rotate-90')} />}
              </button>
              {moreOpen && (
                <ul className={cn('mt-0.5 space-y-0.5', !collapsed && 'pl-4')}>
                  {more.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={sectionLanding(item)}
                        onClick={onNavigate}
                        aria-current={item.href === current ? 'page' : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        className={cn(rowClass(item.href === current), item.href === current && 'bg-sidebar-accent', collapsed ? 'justify-center' : 'gap-3 pl-3')}
                      >
                        <Icon name={item.icon} size={20} />
                        {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )}
          <li>
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                openCustomise();
              }}
              aria-label={collapsed ? 'Customise navigation' : undefined}
              className={cn(rowClass(false), 'w-full text-sidebar-muted', collapsed ? 'justify-center' : 'gap-3 pl-3')}
            >
              <Icon name="tune" size={20} />
              {!collapsed && <span className="flex-1 truncate text-left">Customise navigation</span>}
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={cn('flex h-16 items-center gap-3 border-b border-sidebar-border px-4', collapsed && 'justify-center px-0')}>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Icon name="neurology" size={18} />
      </div>
      {!collapsed && <span className="truncate font-display text-sm font-semibold text-sidebar-foreground-active">Company Brain</span>}
    </div>
  );
}
