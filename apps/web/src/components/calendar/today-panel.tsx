'use client';

import Link from '@/lib/nav';
import { useEffect, useState } from 'react';
import { Button, cn, Icon } from '@company-brain/design-system';

import { eventsBetween, type CalendarEvent } from '@/lib/calendar';
import { durationLabel, freeGaps } from '@/lib/calendar-load';
import { instantOf, keyAdd, timeIn, wall } from '@/lib/calendar-time';
import { useData } from '@/lib/use-data';

import { anchorOf, type Anchor } from './calendar-ui';

/**
 * Today at a glance, whatever the calendar is showing: the next thing on, how much working time is still free,
 * and how many of your tasks are due. Uses the events already loaded when today is on screen, else asks for today alone.
 */
export function TodayPanel({
  events,
  inRange,
  keep,
  zone,
  today,
  dayStart,
  dayEnd,
  dueToday,
  onOpen,
}: {
  events: CalendarEvent[];
  /** Whether `events` covers today. */
  inRange: boolean;
  /** The same filter the views use (hidden calendars, away and focus switches). */
  keep: (e: CalendarEvent) => boolean;
  zone: string;
  today: string;
  dayStart: number;
  dayEnd: number;
  dueToday: number;
  onOpen: (e: CalendarEvent, anchor: Anchor) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const own = useData(inRange ? null : `calendar-today-${zone}-${today}`, () => eventsBetween(instantOf(today, 0, zone), instantOf(keyAdd(today, 1), 0, zone)), []);
  const list = inRange ? events : (Array.isArray(own.data) ? own.data : []).filter(keep);

  const nowMinutes = wall(now, zone).minutes;
  const next = list
    .filter((e) => !e.allDay && e.kind !== 'out_of_office' && e.myResponse !== 'declined' && Date.parse(e.endsAt) > now.getTime() && wall(e.startsAt, zone).key <= today)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  const free = freeGaps(list, today, zone, dayStart, dayEnd, 15, nowMinutes).reduce((n, g) => n + g.to - g.from, 0);
  const pastWork = nowMinutes >= dayEnd * 60;

  return (
    <section aria-label="Today" className="space-y-3 rounded-lg border border-border bg-card p-3">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Today</h2>
      <div className="space-y-1">
        <p className="text-[11px] text-muted-foreground">Up next</p>
        {next ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={(ev) => onOpen(next, anchorOf(ev.currentTarget))} className="min-w-0 flex-1 rounded text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block truncate text-sm font-medium text-foreground">{next.title}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">{when(next, now, zone)}</span>
            </button>
            {next.videoUrl && (
              <Button asChild size="sm" variant="secondary">
                <a href={next.videoUrl} target="_blank" rel="noopener noreferrer" aria-label={`Join ${next.title}`}>
                  <Icon name="videocam" size={16} /> Join
                </a>
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-foreground">Nothing else today.</p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div>
          <dt className="text-[11px] text-muted-foreground">Free time left</dt>
          <dd className={cn('text-sm font-medium tabular-nums', pastWork ? 'text-muted-foreground' : 'text-foreground')}>{pastWork ? 'Day is done' : durationLabel(free)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Tasks due</dt>
          <dd className="text-sm font-medium tabular-nums">
            <Link href="/work/my-tasks" className="text-foreground hover:underline">
              {dueToday}
            </Link>
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** "in 25 min", "in 1h 10m", "now, until 11:00". */
function when(e: CalendarEvent, now: Date, zone: string) {
  const start = Date.parse(e.startsAt);
  if (start <= now.getTime()) return `Now, until ${timeIn(e.endsAt, zone)}`;
  const minutes = Math.max(1, Math.round((start - now.getTime()) / 60_000));
  return `${timeIn(e.startsAt, zone)} · in ${minutes < 60 ? `${minutes} min` : durationLabel(minutes)}`;
}
