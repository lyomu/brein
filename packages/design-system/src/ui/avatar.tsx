'use client';

import * as React from 'react';
import { Avatar as AvatarPrimitive } from 'radix-ui';

import { cn } from '../lib/utils';
import { Icon } from './icon';

const sizes = {
  sm: { box: 'size-6 text-2xs', dot: 'size-2 ring-[1.5px]', icon: 18 },
  md: { box: 'size-8 text-xs', dot: 'size-2.5 ring-2', icon: 22 },
  lg: { box: 'size-10 text-sm', dot: 'size-3 ring-2', icon: 26 },
} as const;

type AvatarSize = keyof typeof sizes;

/** Number of `--avatar-N` colours in tokens.css. */
const AVATAR_COLOURS = 15;

const presenceStyles = {
  online: { colour: 'bg-[var(--presence-online)]', label: 'Online' },
  away: { colour: 'bg-[var(--presence-away)]', label: 'Away' },
  busy: { colour: 'bg-[var(--presence-busy)]', label: 'Busy' },
  offline: { colour: 'bg-[var(--presence-offline)]', label: 'Offline' },
} as const;

type Presence = keyof typeof presenceStyles;

/** Stable colour for a person: the same name always gets the same colour. */
function avatarColourIndex(key: string): number {
  let hash = 0;
  for (const ch of key.trim().toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return (hash % AVATAR_COLOURS) + 1;
}

/** "Amara Okafor" → AO, "leo" → LE, "noah.peters@example.com" → NP. */
/** The name without notes such as "(you)" or "[guest]", which belong beside it, not in the initials. */
const bareName = (name: string) => name.replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || name.trim();

function getInitials(name: string): string {
  const local = bareName(name).split('@')[0] ?? '';
  const parts = local.split(/[\s._-]+/).filter((p) => /^\p{L}/u.test(p));
  if (parts.length >= 2) return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

function Avatar({
  className,
  size = 'md',
  shape = 'circle',
  presence,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & {
  size?: AvatarSize;
  /** `square` marks an AI agent, so people and agents are told apart at a glance. */
  shape?: 'circle' | 'square';
  /** Shows a status dot in the bottom-right corner, with matching screen-reader text. */
  presence?: Presence;
}) {
  const root = (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        'relative flex shrink-0 overflow-hidden',
        shape === 'circle' ? 'rounded-full' : 'rounded-md',
        sizes[size].box,
        className,
      )}
      {...props}
    />
  );
  if (!presence) return root;

  const p = presenceStyles[presence];
  return (
    <span data-slot="avatar-presence" className="relative inline-flex shrink-0">
      {root}
      <span
        aria-hidden
        className={cn('absolute -right-0.5 -bottom-0.5 rounded-full ring-background', sizes[size].dot, p.colour)}
      />
      <span className="sr-only">{p.label}</span>
    </span>
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return <AvatarPrimitive.Image data-slot="avatar-image" className={cn('aspect-square size-full', className)} {...props} />;
}

/**
 * Shown when there is no photo. Pass `name` to get the person's own colour and
 * their initials; string children (initials) also pick a colour. Non-text
 * children, such as an agent icon, keep the neutral style.
 */
function AvatarFallback({
  className,
  name,
  children,
  style,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback> & { name?: string }) {
  const key = name ? bareName(name) : typeof children === 'string' ? children : undefined;
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        'flex size-full items-center justify-center font-semibold',
        key ? 'text-[var(--avatar-foreground)]' : 'bg-primary-subtle text-primary-subtle-foreground',
        className,
      )}
      style={key ? { backgroundColor: `var(--avatar-${avatarColourIndex(key)})`, ...style } : style}
      {...props}
    >
      {children ?? (name ? getInitials(name) : null)}
    </AvatarPrimitive.Fallback>
  );
}

/**
 * Empty person slot, such as "No assignee". The icon is decorative because the
 * visible text beside it names the slot; pass `label` when it stands alone.
 */
function AvatarPlaceholder({ size = 'md', label, className }: { size?: AvatarSize; label?: string; className?: string }) {
  return (
    <span
      data-slot="avatar-placeholder"
      className={cn('flex shrink-0 items-center justify-center text-muted-foreground', sizes[size].box, className)}
    >
      <Icon name="account_circle" size={sizes[size].icon} label={label} />
    </span>
  );
}

export { Avatar, AvatarFallback, AvatarImage, AvatarPlaceholder, avatarColourIndex, getInitials };
export type { Presence };
