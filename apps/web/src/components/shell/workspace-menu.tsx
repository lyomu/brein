'use client';

import { useRouter } from 'next/navigation';
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from '@company-brain/design-system';

import { can, useMe, useSignOut } from '@/lib/session';
import { newWorkspaceUrl, switchWorkspace } from '@/lib/workspaces';

function OrgMark({ name, size = 'sm' }: { name: string; size?: 'sm' | 'lg' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md bg-secondary font-semibold text-body',
        size === 'sm' ? 'size-6 text-xs' : 'size-10 text-sm',
      )}
    >
      {name[0]}
    </span>
  );
}

/** Notion-style workspace menu: organisation, its settings, and account switching. */
export function WorkspaceMenu() {
  const router = useRouter();
  const me = useMe();
  const signOut = useSignOut();
  const org = me.tenant;
  const isAdmin = can(me, 'roles.manage');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Workspace menu: ${org.name}`}
          className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm font-semibold text-sidebar-foreground-active transition-colors hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <OrgMark name={org.name} />
          <span className="truncate">{org.name}</span>
          <Icon name="expand_more" size={18} className="text-sidebar-muted" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-72 p-1.5">
        <div className="flex items-center gap-3 px-2 py-2.5">
          <OrgMark name={org.name} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{org.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="capitalize">{org.plan}</span> plan · {me.user.email}
            </p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => router.push('/admin/general')}>
            <Icon name="settings" size={18} /> Settings
          </DropdownMenuItem>
          {can(me, 'members.invite') && (
            <DropdownMenuItem onSelect={() => router.push('/admin/members')}>
              <Icon name="person_add" size={18} /> Invite people
            </DropdownMenuItem>
          )}
          {isAdmin && (
            <DropdownMenuItem onSelect={() => router.push('/admin/billing')}>
              <Icon name="arrow_circle_up" size={18} /> Upgrade plan
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>

        <DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">{me.user.email}</DropdownMenuLabel>
          {me.workspaces.map((w) => (
            <DropdownMenuItem key={w.slug} onSelect={() => !w.current && void switchWorkspace(w.slug, w.name)}>
              <OrgMark name={w.name} />
              <span className="flex-1 truncate">{w.name}</span>
              {w.kind === 'guest' && <span className="text-xs text-muted-foreground">Guest</span>}
              {w.current && <Icon name="check" size={18} label="Current workspace" className="!text-primary" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => window.location.assign(newWorkspaceUrl())} className="text-primary">
            <Icon name="add" size={18} className="!text-primary" /> New workspace
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <Icon name="logout" size={18} /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
