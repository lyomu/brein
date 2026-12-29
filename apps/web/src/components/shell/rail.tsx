'use client';

import Link, { usePathname } from '@/lib/nav';
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

import { can, useMe } from '@/lib/session';

import { AccountMenu } from './account-menu';
import { useCreate, useCreateItems } from './create';
import { activeHref, navGroups, type NavGroup, type NavItem } from './nav';
import { showsArea, useMyAi } from '@/lib/ai-controls';

const isPinned = (item: NavItem) => item.id === 'admin';
const areas: NavGroup[] = navGroups.map((g) => ({ ...g, items: g.items.filter((i) => !isPinned(i)) })).filter((g) => g.items.length > 0);
const pinned = navGroups.flatMap((g) => g.items).filter(isPinned);

function RailButton({ label, icon, onClick, pressed }: { label: string; icon: string; onClick: () => void; pressed?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-pressed={pressed}
          className="flex size-9 items-center justify-center rounded-full text-sidebar-foreground transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name={icon} size={20} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** An area: its icon with a short name under it. */
function RailItem({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <li className="w-full px-0.5">
      <Link
        href={item.href}
        aria-current={active ? 'page' : undefined}
        className="group flex w-full flex-col items-center gap-0.5 rounded-lg py-0.5 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            'flex h-8 w-11 items-center justify-center rounded-lg transition-colors',
            active
              ? 'bg-sidebar-accent text-sidebar-foreground-active'
              : 'text-sidebar-foreground group-hover:bg-sidebar-hover group-hover:text-sidebar-foreground-active',
          )}
        >
          <Icon name={item.icon} size={20} />
        </span>
        <span
          className={cn(
            'w-full truncate text-center text-3xs font-medium',
            active ? 'text-sidebar-foreground-active' : 'text-sidebar-muted group-hover:text-sidebar-foreground',
          )}
        >
          {item.label}
        </span>
      </Link>
    </li>
  );
}

/**
 * The icon rail, on the frame itself: the 12 global areas (blueprint §7.3) with a short
 * label under each icon, a Create button on top, and personal actions below.
 */
export function Rail({ panelOpen, onTogglePanel }: { panelOpen: boolean; onTogglePanel: () => void }) {
  const pathname = usePathname() ?? '/';
  const active = activeHref(pathname);
  const me = useMe();
  const create = useCreate();
  const createItems = useCreateItems();
  const ai = useMyAi();
  const shown = areas.map((g) => ({ ...g, items: g.items.filter((i) => showsArea(ai, i.id)) })).filter((g) => g.items.length > 0);

  return (
    <div className="flex h-full w-20 shrink-0 flex-col items-center bg-shell py-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Create"
            className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-card transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
          >
            <Icon name="add" size={22} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-48">
          {createItems.map((c) => (
            <DropdownMenuItem key={c.label} onSelect={c.run}>
              <Icon name={c.icon} size={18} /> {c.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <nav aria-label="Main" className="flex min-h-0 w-full flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shown.map((group, gi) => (
          <ul key={gi} className={cn('flex w-full flex-col items-center gap-1.5', gi > 0 && 'mt-4')}>
            {group.items.map((item) => <RailItem key={item.id} item={item} active={item.href === active} />)}
          </ul>
        ))}
        </div>
        {/* Outside the part that scrolls, so Administration is in reach on a short window. */}
        <ul className="mt-2 shrink-0">
          {pinned.map((item) => <RailItem key={item.id} item={item} active={item.href === active} />)}
        </ul>
      </nav>

      <div className="mt-2 flex flex-col items-center gap-1">
        <RailButton
          label={panelOpen ? 'Hide side panel' : 'Show side panel'}
          icon={panelOpen ? 'left_panel_close' : 'left_panel_open'}
          onClick={onTogglePanel}
          pressed={panelOpen}
        />
        {can(me, 'members.invite') && <RailButton label="Invite people" icon="person_add" onClick={create.invite} />}
        <RailButton label="Help" icon="help" onClick={create.help} />
        <div className="mt-1">
          <AccountMenu />
        </div>
      </div>
    </div>
  );
}
