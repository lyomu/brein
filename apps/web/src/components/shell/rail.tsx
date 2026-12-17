'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

import { NotificationBell } from '@/components/notifications/notification-bell';

import { AccountMenu } from './account-menu';
import { activeHref, navGroups } from './nav';

const createItems = [
  { label: 'New task', icon: 'add_task' },
  { label: 'New page', icon: 'note_add' },
  { label: 'New project', icon: 'create_new_folder' },
  { label: 'New message', icon: 'chat' },
];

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

/**
 * Asana-style icon rail: the 11 global areas (blueprint §7.3) with a short
 * label under each icon, a Create button on top, and personal actions below.
 */
export function Rail({ panelOpen, onTogglePanel }: { panelOpen: boolean; onTogglePanel: () => void }) {
  const pathname = usePathname() ?? '/';
  const active = activeHref(pathname);

  return (
    <div className="flex h-full w-[84px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar py-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Create"
            className="mb-4 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-card transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
          >
            <Icon name="add" size={22} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-48">
          {createItems.map((c) => (
            <DropdownMenuItem key={c.label} onSelect={() => toast(`${c.label}: coming soon.`)}>
              <Icon name={c.icon} size={18} /> {c.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <nav aria-label="Main" className="flex w-full flex-1 flex-col items-center overflow-y-auto">
        {navGroups.map((group, gi) => (
          <ul key={gi} className={cn('flex w-full flex-col items-center gap-2', gi > 0 && 'mt-3 border-t border-sidebar-border pt-3')}>
            {group.items.map((item) => {
              const isActive = item.href === active;
              return (
                <li key={item.id} className="w-full px-1.5">
                  <Link
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className="group flex w-full flex-col items-center gap-1 rounded-lg py-1 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        'flex h-8 w-11 items-center justify-center rounded-lg transition-colors',
                        isActive
                          ? 'bg-sidebar-accent text-sidebar-foreground-active'
                          : 'text-sidebar-foreground group-hover:bg-sidebar-hover group-hover:text-sidebar-foreground-active',
                      )}
                    >
                      <Icon name={item.icon} size={20} filled={isActive} />
                    </span>
                    <span
                      className={cn(
                        'w-full truncate px-0.5 text-center text-2xs',
                        isActive ? 'font-semibold text-sidebar-foreground-active' : 'text-sidebar-muted group-hover:text-sidebar-foreground',
                      )}
                    >
                      {item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </nav>

      <div className="mt-3 flex flex-col items-center gap-2 border-t border-sidebar-border pt-3">
        <RailButton
          label={panelOpen ? 'Hide side panel' : 'Show side panel'}
          icon={panelOpen ? 'left_panel_close' : 'left_panel_open'}
          onClick={onTogglePanel}
          pressed={panelOpen}
        />
        <RailButton label="Invite people" icon="person_add" onClick={() => toast('Invitations arrive with identity in Step 1.')} />
        <NotificationBell placement="rail" />
        <RailButton label="Help" icon="help" onClick={() => toast('Help centre: coming soon.')} />
        <div className="mt-1">
          <AccountMenu />
        </div>
      </div>
    </div>
  );
}
