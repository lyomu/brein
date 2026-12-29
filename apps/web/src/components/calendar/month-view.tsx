'use client';

import Link from '@/lib/nav';
import { useMemo, useState } from 'react';
import { Button, cn, Icon, Popover, PopoverContent, PopoverTrigger } from '@company-brain/design-system';

import type { CalendarEvent, CalendarInfo } from '@/lib/calendar';
import { dayLoad, durationLabel, freeGaps, isoWeek } from '@/lib/calendar-load';
import { allDayKeys, dayLabel, instantOf, keyAdd, keyDiff, minutesLabel, segments, timeIn, wall } from '@/lib/calendar-time';

import { anchorOf, blockClasses, eventTone, type Anchor } from './calendar-ui';
import type { DueTask, Slot } from './time-grid';

const LIMIT = 3;

function byDay(events: CalendarEvent[], zone: string) {
  const map = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const keys = e.allDay ? allDayKeys(e.startsAt, e.endsAt) : segments(e.startsAt, e.endsAt, zone).map((s) => s.key);
    for (const k of keys) map.set(k, [...(map.get(k) ?? []), e]);
  }
  for (const list of map.values()) list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt));
  return map;
}

/** The month: six weeks, a few events a day with "+n more", and dragging an event to another day. */
export function MonthView({
  days,
  month,
  zone,
  events,
  calendars,
  due,
  today,
  weekdays,
  dayStart,
  dayEnd,
  onOpen,
  onCreate,
  onMove,
  onPickDay,
  onPickWeek,
}: {
  days: string[];
  /** YYYY-MM of the month shown; days outside it are dimmed. */
  month: string;
  zone: string;
  events: CalendarEvent[];
  calendars: CalendarInfo[];
  due: Map<string, DueTask[]>;
  today: string;
  weekdays: string[];
  dayStart: number;
  dayEnd: number;
  onOpen: (e: CalendarEvent, anchor: Anchor) => void;
  onCreate: (slot: Slot, anchor: Anchor) => void;
  onMove: (e: CalendarEvent, startsAt: string, endsAt: string) => void;
  onPickDay: (key: string) => void;
  /** Opens the week that starts on this day. */
  onPickWeek: (key: string) => void;
}) {
  const map = useMemo(() => byDay(events, zone), [events, zone]);
  const [dragging, setDragging] = useState<CalendarEvent | null>(null);
  const [over, setOver] = useState<string | null>(null);

  function drop(key: string) {
    const e = dragging;
    setDragging(null);
    setOver(null);
    if (!e) return;
    const fromKey = e.allDay ? e.startsAt.slice(0, 10) : wall(e.startsAt, zone).key;
    const shift = keyDiff(key, fromKey);
    if (shift === 0) return;
    if (e.allDay) {
      onMove(e, `${keyAdd(e.startsAt.slice(0, 10), shift)}T00:00:00.000Z`, `${keyAdd(e.endsAt.slice(0, 10), shift)}T00:00:00.000Z`);
    } else {
      const s = wall(e.startsAt, zone);
      const start = instantOf(keyAdd(s.key, shift), s.minutes, zone);
      onMove(e, start.toISOString(), new Date(start.getTime() + Date.parse(e.endsAt) - Date.parse(e.startsAt)).toISOString());
    }
  }

  const chip = (e: CalendarEvent) => (
    <button
      type="button"
      draggable={e.canEdit && e.kind !== 'out_of_office'}
      onDragStart={(ev) => {
        ev.dataTransfer?.setData('text/plain', e.eventId);
        setDragging(e);
      }}
      onDragEnd={() => {
        setDragging(null);
        setOver(null);
      }}
      onClick={(ev) => onOpen(e, anchorOf(ev.currentTarget))}
      aria-label={`${e.title}${e.allDay ? ', all day' : `, ${timeIn(e.startsAt, zone)}`}${e.recurring ? ', repeats' : ''}`}
      className={cn(
        'flex w-full items-center gap-1 truncate rounded-sm px-1 py-0.5 text-left text-xs hover:brightness-95',
        e.allDay || e.kind === 'out_of_office' ? blockClasses(e, calendars) : cn('text-foreground hover:bg-secondary', e.myResponse === 'declined' && 'line-through opacity-60'),
      )}
    >
      {!e.allDay && e.kind !== 'out_of_office' && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', eventTone(e, calendars).dot)} />}
      {!e.allDay && <span className="shrink-0 text-muted-foreground">{timeIn(e.startsAt, zone)}</span>}
      <span className="truncate">{e.title}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] border-b border-border text-xs font-medium text-muted-foreground max-sm:grid-cols-[1.5rem_repeat(7,minmax(0,1fr))]" aria-hidden="true">
        <div className="py-1.5 text-center text-[10px]">Wk</div>
        {weekdays.map((d) => (
          <div key={d} className="border-l border-border px-2 py-1.5 max-sm:px-0 max-sm:text-center">
            {d}
          </div>
        ))}
      </div>
      <ol aria-label={dayLabel(`${month}-15`, { month: 'long', year: 'numeric' })} className="grid min-h-0 flex-1 auto-rows-fr grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] overflow-y-auto max-sm:grid-cols-[1.5rem_repeat(7,minmax(0,1fr))]">
        {days.flatMap((k, i) => {
          const week =
            i % 7 === 0 ? (
              <li key={`w-${k}`} className="border-b border-border">
                <button
                  type="button"
                  onClick={() => onPickWeek(k)}
                  aria-label={`Week ${isoWeek(k)}, show the week`}
                  className="w-full py-1.5 text-center text-[10px] tabular-nums text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isoWeek(k)}
                </button>
              </li>
            ) : null;
          const list = map.get(k) ?? [];
          const tasks = due.get(k) ?? [];
          const outside = !k.startsWith(month);
          const full = dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long' });
          const load = dayLoad(events, k, zone, dayStart, dayEnd);
          const share = load.capacity ? Math.min(1, load.booked / load.capacity) : 0;
          return [week, (
            <li
              key={k}
              aria-label={full}
              className={cn('relative flex min-h-24 flex-col gap-0.5 border-b border-l border-border p-1 max-sm:min-h-16 max-sm:items-center max-sm:p-0.5', outside && 'bg-secondary/40', k === today && 'bg-primary-subtle/40', over === k && 'bg-primary-subtle')}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(k);
              }}
              onDragLeave={() => setOver((o) => (o === k ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                drop(k);
              }}
              onDoubleClick={(e) => {
                if (e.target !== e.currentTarget) return;
                onCreate({ startsAt: `${k}T00:00:00.000Z`, endsAt: `${keyAdd(k, 1)}T00:00:00.000Z`, allDay: true }, anchorOf(e.currentTarget));
              }}
            >
              {k === today && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-primary" />}
              {/* On a phone the whole day is the tap target: it opens the day. */}
              <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onPickDay(k)} className="absolute inset-0 z-10 sm:hidden" />
              <div className="flex items-center justify-between max-sm:justify-center">
                <button
                  type="button"
                  aria-label={`${full}, show the day`}
                  onClick={() => onPickDay(k)}
                  className={cn(
                    'flex items-baseline gap-1.5 rounded px-1 text-xs font-semibold tabular-nums hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
                    k === today ? 'text-primary' : outside ? 'text-muted-foreground' : 'text-foreground',
                  )}
                >
                  {Number(k.slice(8))}
                  {k === today && <span className="text-[10px] font-medium uppercase tracking-wide max-sm:hidden">Today</span>}
                </button>
                <button
                  type="button"
                  aria-label={`Add an event on ${full}`}
                  onClick={(e) => onCreate({ startsAt: instantOf(k, 9 * 60, zone).toISOString(), endsAt: instantOf(k, 10 * 60, zone).toISOString(), allDay: false }, anchorOf(e.currentTarget))}
                  className="grid size-6 place-items-center rounded text-muted-foreground opacity-0 hover:bg-secondary focus-visible:opacity-100 max-sm:hidden [li:hover_&]:opacity-100"
                >
                  <Icon name="add" size={14} />
                </button>
              </div>
              {/* On a phone a dot per event (and a grey one per task due), as a day's title wouldn't fit. */}
              {(list.length > 0 || tasks.length > 0) && (
                <span aria-hidden="true" className="flex flex-wrap justify-center gap-0.5 pt-0.5 sm:hidden">
                  {list.slice(0, 4).map((e) => (
                    <span key={`${e.eventId}-${e.occursAt ?? e.startsAt}`} className={cn('size-1.5 rounded-full', eventTone(e, calendars).dot)} />
                  ))}
                  {tasks.length > 0 && list.length < 4 && <span className="size-1.5 rounded-full bg-muted-foreground/50" />}
                  {list.length > 4 && <span className="text-[9px] leading-none text-muted-foreground">+{list.length - 4}</span>}
                </span>
              )}
              <ul className="flex flex-col gap-0.5 max-sm:hidden">
                {list.slice(0, LIMIT).map((e) => (
                  <li key={`${e.eventId}-${e.occursAt ?? e.startsAt}`}>{chip(e)}</li>
                ))}
                {list.length > LIMIT && (
                  <li>
                    <Popover>
                      <PopoverTrigger asChild>
                        <button type="button" className="w-full rounded-sm px-1 text-left text-xs font-medium text-muted-foreground hover:bg-secondary">
                          +{list.length - LIMIT} more
                        </button>
                      </PopoverTrigger>
                      <PopoverContent aria-label={full} className="w-64 p-2">
                        <div className="mb-1 flex items-center justify-between px-1">
                          <span className="text-sm font-medium text-foreground">{dayLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                          <Button variant="ghost" size="sm" onClick={() => onPickDay(k)}>
                            Open day
                          </Button>
                        </div>
                        <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                          {list.map((e) => (
                            <li key={`${e.eventId}-${e.occursAt ?? e.startsAt}`}>{chip(e)}</li>
                          ))}
                        </ul>
                      </PopoverContent>
                    </Popover>
                  </li>
                )}
                {tasks.slice(0, LIMIT).map((t) => (
                  <li key={t.id}>
                    <Link href={`/work/tasks/${t.key}`} className="flex items-center gap-1 truncate rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:bg-secondary">
                      <Icon name="flag" size={12} className="shrink-0" />
                      <span className="truncate">
                        {t.key} {t.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {load.booked > 0 && (
                <span className="mt-auto block h-0.5 max-sm:hidden overflow-hidden rounded-full bg-secondary" title={`${durationLabel(load.booked)} booked of ${durationLabel(load.capacity)}`}>
                  <span className={cn('block h-full', share > 0.85 ? 'bg-warning' : 'bg-primary/60')} style={{ width: `${share * 100}%` }} />
                </span>
              )}
            </li>
          )];
        })}
      </ol>
    </div>
  );
}

/** The next 30 days as a schedule: a heading per day, its events in order, and the free stretches of working time between them. */
export function AgendaView({
  from,
  zone,
  events,
  calendars,
  due,
  today,
  dayStart,
  dayEnd,
  onOpen,
}: {
  from: string;
  zone: string;
  events: CalendarEvent[];
  calendars: CalendarInfo[];
  due: Map<string, DueTask[]>;
  today: string;
  dayStart: number;
  dayEnd: number;
  onOpen: (e: CalendarEvent, anchor: Anchor) => void;
}) {
  const map = useMemo(() => byDay(events, zone), [events, zone]);
  const keys = Array.from({ length: 30 }, (_, i) => keyAdd(from, i)).filter((k) => (map.get(k)?.length ?? 0) > 0 || (due.get(k)?.length ?? 0) > 0);
  if (keys.length === 0) {
    return <p className="p-8 text-center text-sm text-muted-foreground">Nothing in the next 30 days.</p>;
  }
  return (
    <ol aria-label="Agenda" className="min-h-0 flex-1 overflow-y-auto pb-4">
      {keys.map((k) => {
        const list = map.get(k) ?? [];
        // free stretches of working time, placed among the day's timed events
        const gaps = freeGaps(list, k, zone, dayStart, dayEnd, 30).map((g) => ({ gap: g, at: instantOf(k, g.from, zone).toISOString() }));
        const rows: ({ e: CalendarEvent } | { gap: { from: number; to: number }; at: string })[] = [
          ...list.map((e) => ({ e })),
          ...(list.some((e) => !e.allDay) ? gaps : []),
        ].sort((a, b) => {
          const t = (r: typeof a) => ('e' in r ? (r.e.allDay ? -Infinity : Date.parse(r.e.startsAt)) : Date.parse(r.at));
          return t(a) - t(b);
        });
        return (
        <li key={k}>
          <h3 className={cn('sticky top-0 z-10 flex items-baseline gap-2 border-b border-border bg-background/95 px-4 py-2 text-sm font-semibold backdrop-blur md:px-6', k === today ? 'text-primary' : 'text-foreground')}>
            {dayLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })}
            {k === today && <span className="text-[10px] font-medium uppercase tracking-wide">Today</span>}
          </h3>
          <ul className="flex min-w-0 flex-col gap-1 px-4 py-2 md:px-6" aria-label={dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long' })}>
            {rows.map((r) => 'gap' in r ? (
              <li key={`gap-${r.gap.from}`} className="flex items-center gap-3 text-xs text-muted-foreground">
                <span aria-hidden="true" className="w-2.5 shrink-0 border-t border-dashed border-border" />
                <span className="w-32 shrink-0 tabular-nums">{minutesLabel(r.gap.from)} – {minutesLabel(r.gap.to)}</span>
                <span>{durationLabel(r.gap.to - r.gap.from)} free</span>
              </li>
            ) : ((e) => (
              <li key={`${e.eventId}-${e.occursAt ?? e.startsAt}`} className="flex items-center gap-3">
                <span aria-hidden="true" className={cn('h-4 w-1 shrink-0 rounded-full', eventTone(e, calendars).dot)} />
                <span className="w-32 shrink-0 text-sm tabular-nums text-muted-foreground">{e.allDay ? 'All day' : `${timeIn(e.startsAt, zone)} – ${timeIn(e.endsAt, zone)}`}</span>
                <button
                  type="button"
                  onClick={(ev) => onOpen(e, anchorOf(ev.currentTarget))}
                  className={cn('min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground hover:underline', e.myResponse === 'declined' && 'line-through opacity-60')}
                >
                  {e.title}
                  {e.location && <span className="font-normal text-muted-foreground"> · {e.location}</span>}
                </button>
                {e.videoUrl && (
                  <Button asChild size="sm" variant="secondary">
                    <a href={e.videoUrl} target="_blank" rel="noopener noreferrer">
                      <Icon name="videocam" size={16} /> Join
                    </a>
                  </Button>
                )}
              </li>
            ))(r.e))}
            {(due.get(k) ?? []).map((t) => (
              <li key={t.id} className="flex items-center gap-3">
                <Icon name="flag" size={12} className="w-2.5 shrink-0 text-muted-foreground" />
                <span className="w-32 shrink-0 text-sm text-muted-foreground">Due</span>
                <Link href={`/work/tasks/${t.key}`} className="truncate text-sm text-foreground hover:underline">
                  {t.key} {t.title}
                </Link>
              </li>
            ))}
          </ul>
        </li>
        );
      })}
    </ol>
  );
}

/** A small month for jumping to a date; the range on screen is highlighted. */
export function MiniMonth({
  month,
  weekStart,
  today,
  selected,
  onMonth,
  onPick,
}: {
  month: string;
  weekStart: 0 | 1;
  today: string;
  selected: Set<string>;
  onMonth: (month: string) => void;
  onPick: (key: string) => void;
}) {
  const first = `${month}-01`;
  const start = keyAdd(first, -((new Date(`${first}T12:00:00Z`).getUTCDay() - weekStart + 7) % 7));
  const days = Array.from({ length: 42 }, (_, i) => keyAdd(start, i));
  const names = Array.from({ length: 7 }, (_, i) => dayLabel(keyAdd(start, i), { weekday: 'narrow' }));
  const step = (n: number) => onMonth(keyAdd(`${month}-15`, n * 30).slice(0, 7));
  return (
    <div className="select-none">
      <div className="mb-1 flex items-center justify-between">
        <span className="pl-1 text-sm font-medium text-foreground">{dayLabel(first, { month: 'long', year: 'numeric' })}</span>
        <div className="flex">
          <Button variant="ghost" size="icon-sm" aria-label="Previous month in the small calendar" onClick={() => step(-1)}>
            <Icon name="chevron_left" size={16} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next month in the small calendar" onClick={() => step(1)}>
            <Icon name="chevron_right" size={16} />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-muted-foreground" aria-hidden="true">
        {names.map((n, i) => (
          <span key={i}>{n}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {days.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onPick(k)}
            aria-label={dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            aria-current={k === today ? 'date' : undefined}
            className={cn(
              'grid h-7 w-full place-items-center text-xs tabular-nums hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
              !k.startsWith(month) && 'text-faint-foreground',
              selected.has(k) && 'bg-primary-subtle text-primary-subtle-foreground hover:bg-primary-subtle',
              k === today && 'rounded font-semibold text-primary ring-1 ring-inset ring-primary',
            )}
          >
            {Number(k.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}
