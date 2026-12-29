'use client';

import Link from '@/lib/nav';
import {
  Avatar,
  AvatarFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Icon,
  useTheme,
} from '@company-brain/design-system';

import { usePresence } from '@/lib/realtime';
import { useMe, useSignOut } from '@/lib/session';

import { navLayouts, useNavLayout, type NavLayout } from './nav-layout';

/** Personal menu: profile, preferences, theme and sign-out. Organisation settings live in the workspace menu. */
export function AccountMenu({ side = 'right' }: { side?: 'right' | 'bottom' }) {
  const { theme = 'system', setTheme } = useTheme();
  const { layout, setLayout } = useNavLayout();
  const { user } = useMe();
  const signOut = useSignOut();
  const presence = usePresence(user.membershipId);
  const me = { name: user.name, email: user.email };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
        >
          <Avatar presence={presence === 'offline' ? undefined : presence}>
            <AvatarFallback name={me.name} />
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="end" className="w-60">
        <DropdownMenuLabel className="font-medium">
          <span className="block truncate text-sm font-semibold text-foreground">{me.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{me.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account/profile">
            <Icon name="person" size={18} /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/account/preferences">
            <Icon name="tune" size={18} /> Preferences
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/account/security">
            <Icon name="lock" size={18} /> Security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/account/ai-usage">
            <Icon name="auto_awesome" size={18} /> Your AI usage
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Icon name="contrast" size={18} /> Theme
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-36">
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Icon name="view_sidebar" size={18} /> Navigation
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuRadioGroup value={layout} onValueChange={(v) => setLayout(v as NavLayout)}>
              {navLayouts.map((l) => (
                <DropdownMenuRadioItem key={l.value} value={l.value}>
                  {l.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem asChild>
          <Link href="/gallery">
            <Icon name="palette" size={18} /> Design gallery
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="danger" onSelect={() => void signOut()}>
          <Icon name="logout" size={18} /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
