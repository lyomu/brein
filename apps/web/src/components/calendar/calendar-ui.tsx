'use client';

import { useState } from 'react';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Popover,
  PopoverAnchor,
  PopoverContent,
  useIsMobile,
} from '@company-brain/design-system';

import type { CalendarEvent, CalendarInfo, Scope } from '@/lib/calendar';

/** A point on screen something was opened from, so a popover can sit next to it. */
export type Anchor = { left: number; top: number; width: number; height: number };
export const anchorOf = (el: Element | null): Anchor => {
  const r = el?.getBoundingClientRect();
  if (!r || (r.width === 0 && r.height === 0)) {
    const w = typeof window === 'undefined' ? 800 : window.innerWidth;
    const h = typeof window === 'undefined' ? 600 : window.innerHeight;
    return { left: w / 2, top: h / 3, width: 0, height: 0 };
  }
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/** A popover beside a spot on screen (an event, a dragged slot), not beside a button. */
export function AnchoredPopover({
  anchor,
  onClose,
  label,
  className,
  children,
}: {
  anchor: Anchor | null;
  onClose: () => void;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  // A phone has no room beside the tapped spot: the same panel slides up from the bottom instead.
  const mobile = useIsMobile();
  if (mobile) {
    return (
      <Dialog open={anchor !== null} onOpenChange={(o) => !o && onClose()}>
        <DialogContent showCloseButton={false} className={cn('gap-0 p-0 max-sm:px-0 max-sm:pt-5', className)}>
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {children}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Popover open={anchor !== null} onOpenChange={(o) => !o && onClose()}>
      <PopoverAnchor asChild>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed"
          style={anchor ? { left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height } : { left: 0, top: 0 }}
        />
      </PopoverAnchor>
      {anchor && (
        <PopoverContent
          aria-label={label}
          side="right"
          align="start"
          collisionPadding={12}
          className={cn('w-[22rem] max-w-[calc(100vw-2rem)] p-0', className)}
          onOpenAutoFocus={(e) => {
            // focus the first field or button inside rather than the panel itself
            const first = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('input, button, a[href]');
            if (first) {
              e.preventDefault();
              first.focus();
            }
          }}
        >
          {children}
        </PopoverContent>
      )}
    </Popover>
  );
}

// ---- Colours -----------------------------------------------------------------------------------

/* A light tint of the calendar's colour with ordinary text and a coloured edge: quieter than solid fills. */
const TONES = [
  { block: 'bg-info-subtle/60 text-foreground border-info', dot: 'bg-info' },
  { block: 'bg-success-subtle/60 text-foreground border-success', dot: 'bg-success' },
  { block: 'bg-warning-subtle/60 text-foreground border-warning', dot: 'bg-warning' },
  { block: 'bg-destructive-subtle/60 text-foreground border-destructive', dot: 'bg-destructive' },
];
const PERSONAL = { block: 'bg-primary-subtle/60 text-foreground border-primary', dot: 'bg-primary' };
const FOCUS = { block: 'bg-secondary text-foreground border-foreground border-dashed', dot: 'bg-foreground' };
const AWAY = {
  block:
    'border-muted-foreground text-muted-foreground bg-muted bg-[repeating-linear-gradient(135deg,var(--color-border)_0_6px,transparent_6px_12px)]',
  dot: 'bg-muted-foreground',
};

/** Each calendar keeps one colour: yours is the brand colour, the others take turns through the palette. */
export function toneOf(calendarId: string, kind: string, calendars: CalendarInfo[]) {
  if (kind === 'personal') return PERSONAL;
  const others = calendars.filter((c) => c.kind !== 'personal');
  const i = others.findIndex((c) => c.id === calendarId);
  return TONES[(i < 0 ? hash(calendarId) : i) % TONES.length]!;
}

export function eventTone(e: CalendarEvent, calendars: CalendarInfo[]) {
  if (e.kind === 'out_of_office') return AWAY;
  if (e.kind === 'focus') return FOCUS;
  return toneOf(e.calendarId, e.calendarKind, calendars);
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Classes for an event's block: its colour, plus how your answer shows (declined struck through, unanswered outlined). */
export function blockClasses(e: CalendarEvent, calendars: CalendarInfo[]) {
  return cn(
    'border-l-[3px] ring-1 ring-inset ring-border/60',
    eventTone(e, calendars).block,
    e.myResponse === 'pending' && 'bg-card border-dashed',
    e.myResponse === 'declined' && 'line-through opacity-60',
  );
}

// ---- This event / following / all --------------------------------------------------------------

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'this', label: 'This event' },
  { value: 'following', label: 'This and following events' },
  { value: 'all', label: 'All events' },
];

export type ScopeAsk = { title: string; action: string; allowThisOnly?: boolean; onPick: (scope: Scope) => void };

/** Asks which dates a change to a repeating event is for, as Google Calendar and Outlook do. */
export function ScopeDialog({ ask, onClose }: { ask: ScopeAsk | null; onClose: () => void }) {
  return (
    <Dialog open={ask !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">{ask && <ScopeBody ask={ask} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function ScopeBody({ ask, onClose }: { ask: ScopeAsk; onClose: () => void }) {
  const [scope, setScope] = useState<Scope>('this');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onClose();
        ask.onPick(scope);
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>{ask.title}</DialogTitle>
        <DialogDescription>This event repeats. Which dates should this apply to?</DialogDescription>
      </DialogHeader>
      <fieldset className="space-y-2">
        <legend className="sr-only">Apply to</legend>
        {SCOPES.filter((s) => !ask.allowThisOnly || s.value === 'this').map((s) => (
          <label key={s.value} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
            <input type="radio" name="scope" value={s.value} checked={scope === s.value} onChange={() => setScope(s.value)} className="size-4 accent-primary" />
            {s.label}
          </label>
        ))}
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">{ask.action}</Button>
      </DialogFooter>
    </form>
  );
}
