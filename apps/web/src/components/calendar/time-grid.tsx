'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn, Icon } from '@company-brain/design-system';

import type { Block, CalendarEvent, CalendarInfo } from '@/lib/calendar';
import { dayLoad, durationLabel } from '@/lib/calendar-load';
import {
  allDayKeys,
  dayLabel,
  hourLabel,
  instantOf,
  layoutColumns,
  minutesLabel,
  segments,
  snap,
  timeIn,
  wall,
  zoneShort,
} from '@/lib/calendar-time';

import { anchorOf, blockClasses, type Anchor } from './calendar-ui';

export const HOUR_PX = 48;
const MIN_MOVE_PX = 4;

export interface DueTask {
  id: string;
  key: string;
  title: string;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
  allDay: boolean;
}

type Drag =
  | { kind: 'create'; day: string; from: number; to: number; startY: number; moved: boolean }
  | { kind: 'move' | 'resize'; event: CalendarEvent; day: string; from: number; to: number; startX: number; startY: number; dayShift: number; delta: number; moved: boolean };

const isLong = (e: CalendarEvent) => e.allDay || Date.parse(e.endsAt) - Date.parse(e.startsAt) >= 86_400_000;
const editable = (e: CalendarEvent) => e.canEdit && e.kind !== 'out_of_office';

/** The day and week views: hours down the side, an all-day row, a line at now, and dragging to create, move and resize. */
export function TimeGrid({
  days,
  zone,
  secondZone,
  events,
  calendars,
  due,
  busy,
  dayStart,
  dayEnd,
  today,
  onOpen,
  onCreate,
  onMove,
  onPickDay,
}: {
  days: string[];
  zone: string;
  secondZone?: string;
  events: CalendarEvent[];
  calendars: CalendarInfo[];
  due: Map<string, DueTask[]>;
  busy: { membershipId: string; name: string; busy: Block[] }[];
  dayStart: number;
  dayEnd: number;
  today: string;
  onOpen: (e: CalendarEvent, anchor: Anchor) => void;
  onCreate: (slot: Slot, anchor: Anchor) => void;
  onMove: (e: CalendarEvent, startsAt: string, endsAt: string) => void;
  onPickDay: (key: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  // On a touch screen a finger scrolls the hours; a tap opens an event or starts one on empty time (no dragging).
  const tap = useRef<{ day: string; from: number; y: number } | null>(null);
  const touched = useRef(false);
  const multi = days.length > 1;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  // open at the start of the working day
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, (dayStart - 1) * HOUR_PX - 12); // a little above, so the first hour's label isn't cut
  }, [dayStart]);

  const { allDay, timed } = useMemo(() => {
    const allDay = new Map<string, CalendarEvent[]>();
    const timed = new Map<string, { e: CalendarEvent; from: number; to: number }[]>();
    for (const e of events) {
      if (isLong(e)) {
        const keys = e.allDay ? allDayKeys(e.startsAt, e.endsAt) : segments(e.startsAt, e.endsAt, zone).map((s) => s.key);
        for (const k of keys) allDay.set(k, [...(allDay.get(k) ?? []), e]);
      } else {
        for (const s of segments(e.startsAt, e.endsAt, zone)) timed.set(s.key, [...(timed.get(s.key) ?? []), { e, from: s.from, to: s.to }]);
      }
    }
    return { allDay, timed };
  }, [events, zone]);

  const nowWall = wall(now, zone);
  const loads = useMemo(() => new Map(days.map((k) => [k, dayLoad(events, k, zone, dayStart, dayEnd)])), [days, events, zone, dayStart, dayEnd]);
  const nowOnScreen = days.includes(nowWall.key);
  const minuteAt = (clientY: number, el: Element) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1440, snap(((clientY - r.top) / HOUR_PX) * 60)));
  };
  const dayIndexAt = (clientX: number) => {
    const r = columns.current?.getBoundingClientRect();
    if (!r || r.width === 0) return 0;
    return Math.max(0, Math.min(days.length - 1, Math.floor(((clientX - r.left) / r.width) * days.length)));
  };
  const set = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  function startCreate(e: React.PointerEvent<HTMLDivElement>, day: string) {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const from = Math.min(1425, Math.floor(minuteAt(e.clientY, e.currentTarget) / 15) * 15);
    if (e.pointerType === 'touch') {
      tap.current = { day, from: Math.floor(from / 30) * 30, y: e.clientY };
      return;
    }
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* not supported */
    }
    set({ kind: 'create', day, from, to: from + 15, startY: e.clientY, moved: false });
  }

  function startMove(e: React.PointerEvent, ev: CalendarEvent, day: string, from: number, to: number, kind: 'move' | 'resize') {
    touched.current = e.pointerType === 'touch';
    if (touched.current) return;
    if (e.button !== 0 || !editable(ev)) return;
    e.stopPropagation();
    try {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* not supported */
    }
    set({ kind, event: ev, day, from, to, startX: e.clientX, startY: e.clientY, dayShift: 0, delta: 0, moved: false });
  }

  function onPointerMove(e: React.PointerEvent, column?: Element) {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'create') {
      const col = column ?? e.currentTarget;
      const m = minuteAt(e.clientY, col);
      const moved = d.moved || Math.abs(e.clientY - d.startY) > MIN_MOVE_PX;
      set({ ...d, moved, to: Math.max(d.from + 15, m) });
      return;
    }
    const moved = d.moved || Math.abs(e.clientY - d.startY) > MIN_MOVE_PX || Math.abs(e.clientX - d.startX) > MIN_MOVE_PX;
    const delta = snap(((e.clientY - d.startY) / HOUR_PX) * 60);
    const dayShift = d.kind === 'move' ? dayIndexAt(e.clientX) - days.indexOf(d.day) : 0;
    set({ ...d, moved, delta, dayShift });
  }

  function endCreate(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'touch') return; // a tap creates on click (tapCreate), so the new popover isn't closed by that same click
    const d = dragRef.current;
    if (!d || d.kind !== 'create') return;
    set(null);
    const to = d.moved ? d.to : Math.min(1440, d.from + 60);
    const ghost = e.currentTarget.querySelector('[data-ghost]');
    onCreate({ startsAt: instantOf(d.day, d.from, zone).toISOString(), endsAt: instantOf(d.day, to, zone).toISOString(), allDay: false }, anchorOf(ghost ?? e.currentTarget));
  }

  /** A tap (not a scroll, which cancels the pointer and sends no click) on empty time: an hour from there. */
  function tapCreate(e: React.MouseEvent<HTMLDivElement>) {
    const t = tap.current;
    tap.current = null;
    if (!t || e.target !== e.currentTarget || Math.abs(e.clientY - t.y) > 10) return;
    onCreate({ startsAt: instantOf(t.day, t.from, zone).toISOString(), endsAt: instantOf(t.day, Math.min(1440, t.from + 60), zone).toISOString(), allDay: false }, { left: e.clientX, top: e.clientY, width: 1, height: 1 });
  }

  function endMove(e: React.PointerEvent, ev: CalendarEvent) {
    const d = dragRef.current;
    if (!d || d.kind === 'create') return;
    set(null);
    e.stopPropagation();
    if (!d.moved) {
      onOpen(ev, anchorOf(e.currentTarget as Element));
      return;
    }
    const length = Date.parse(ev.endsAt) - Date.parse(ev.startsAt);
    if (d.kind === 'move') {
      const day = days[Math.max(0, Math.min(days.length - 1, days.indexOf(d.day) + d.dayShift))]!;
      const start = instantOf(day, Math.max(0, Math.min(1440 - 15, d.from + d.delta)), zone);
      if (start.getTime() === Date.parse(ev.startsAt)) return;
      onMove(ev, start.toISOString(), new Date(start.getTime() + length).toISOString());
    } else {
      const end = instantOf(d.day, Math.max(d.from + 15, Math.min(1440, d.to + d.delta)), zone);
      if (end.getTime() === Date.parse(ev.endsAt)) return;
      onMove(ev, ev.startsAt, end.toISOString());
    }
  }

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const gutter = secondZone ? 'grid-cols-[3.5rem_3.5rem_1fr] max-sm:grid-cols-[2.25rem_2.25rem_1fr]' : 'grid-cols-[3.5rem_1fr] max-sm:grid-cols-[2.5rem_1fr]';
  const cols = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* day headings and the all-day row */}
      <div className={cn('grid shrink-0 border-b border-border', gutter)}>
        {secondZone && <div className="self-end pb-1 text-center text-[10px] text-muted-foreground">{zoneShort(secondZone)}</div>}
        <div className="self-end pb-1 text-center text-[10px] text-muted-foreground">{zoneShort(zone)}</div>
        <div className="grid" style={cols}>
          {days.map((k) => {
            const isToday = k === today;
            const load = loads.get(k)!;
            const share = load.capacity ? Math.min(1, load.booked / load.capacity) : 0;
            return (
              <div key={k} className={cn('relative flex flex-col gap-1 border-l border-border px-2 pb-1.5 pt-2', multi && 'max-sm:items-center max-sm:px-0.5', isToday && 'bg-primary-subtle/40')}>
                {isToday && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-primary" />}
                <button
                  type="button"
                  onClick={() => onPickDay(k)}
                  aria-label={`${dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long' })}, show the day`}
                  className={cn(
                    'flex items-baseline gap-1.5 self-start rounded px-1 -mx-1 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
                    multi && 'max-sm:mx-0 max-sm:flex-col max-sm:items-center max-sm:gap-0 max-sm:self-center max-sm:px-0',
                  )}
                >
                  <span className={cn('text-xs font-medium', isToday ? 'text-primary' : 'text-muted-foreground')}>{dayLabel(k, { weekday: 'short' })}</span>
                  <span className={cn('text-base font-semibold tabular-nums', isToday ? 'text-primary' : 'text-foreground')}>{Number(k.slice(8))}</span>
                  {isToday && <span className={cn('text-[10px] font-medium uppercase tracking-wide text-primary', multi && 'max-sm:hidden')}>Today</span>}
                </button>
                <div className={cn('flex items-center gap-1.5', multi && 'max-sm:hidden')} title={`${durationLabel(load.booked)} booked of ${durationLabel(load.capacity)} working time`}>
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                    <span className={cn('block h-full rounded-full', share > 0.85 ? 'bg-warning' : 'bg-primary/60')} style={{ width: `${share * 100}%` }} />
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {durationLabel(load.booked)} of {durationLabel(load.capacity)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className={cn('grid shrink-0 border-b border-border', gutter)}>
        {secondZone && <div />}
        <div className="py-1 pr-1 text-right text-[10px] text-muted-foreground max-sm:leading-tight">all day</div>
        <div className="grid" style={cols}>
          {days.map((k) => (
            <ul
              key={k}
              aria-label={`All day, ${dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long' })}`}
              className="flex min-h-7 flex-col gap-0.5 border-l border-border p-0.5"
              onDoubleClick={(e) => {
                if (e.target !== e.currentTarget) return;
                onCreate({ startsAt: `${k}T00:00:00.000Z`, endsAt: `${dayAfter(k)}T00:00:00.000Z`, allDay: true }, anchorOf(e.currentTarget));
              }}
            >
              {(allDay.get(k) ?? []).map((e) => (
                <li key={`${e.eventId}-${e.occursAt ?? e.startsAt}`}>
                  <button
                    type="button"
                    onClick={(ev) => onOpen(e, anchorOf(ev.currentTarget))}
                    className={cn('flex w-full items-center gap-1 truncate rounded-sm px-1.5 py-0.5 text-left text-xs font-medium', blockClasses(e, calendars))}
                  >
                    {e.kind === 'out_of_office' && <Icon name="flight" size={12} className="shrink-0" />}
                    <span className="truncate">{e.title}</span>
                  </button>
                </li>
              ))}
              {(due.get(k) ?? []).map((t) => (
                <li key={t.id}>
                  <Link href={`/work/tasks/${t.key}`} className="flex items-center gap-1 truncate rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-secondary">
                    <Icon name="flag" size={12} className="shrink-0" />
                    <span className="truncate">
                      {t.key} {t.title}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      {/* the hours */}
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
        <div className={cn('grid', gutter)} style={{ height: 24 * HOUR_PX }}>
          {secondZone && <HourGutter zone={secondZone} base={zone} day={days[0]!} />}
          <div aria-hidden="true" className="relative">
            {hours.map((h) =>
              h === 0 || (nowOnScreen && Math.abs(nowWall.minutes - h * 60) < 15) ? null : (
                <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground" style={{ top: h * HOUR_PX }}>
                  {hourLabel(h)}
                </span>
              ),
            )}
            {nowOnScreen && (
              <span className="absolute right-1 z-20 -translate-y-1/2 whitespace-nowrap rounded bg-primary px-1 text-[10px] font-medium tabular-nums text-primary-foreground max-sm:right-0.5 max-sm:px-0.5 max-sm:text-[9px]" style={{ top: (nowWall.minutes / 60) * HOUR_PX }}>
                {minutesLabel(nowWall.minutes)}
              </span>
            )}
          </div>
          <div ref={columns} className="relative grid" style={cols}>
            {days.map((k, i) => {
              const items = layoutColumns((timed.get(k) ?? []).map((x) => ({ ...x, id: `${x.e.eventId}-${x.e.occursAt ?? x.e.startsAt}` })));
              const others = busy.flatMap((p) =>
                p.busy.flatMap((b) => segments(b.startsAt, b.endsAt, zone).filter((s) => s.key === k).map((s) => ({ ...s, name: p.name }))),
              );
              return (
                <div
                  key={k}
                  role="group"
                  aria-label={dayLabel(k, { weekday: 'long', day: 'numeric', month: 'long' })}
                  data-day={k}
                  className="relative cursor-cell touch-none border-l border-border touch:touch-pan-y"
                  style={{
                    backgroundImage: `linear-gradient(to bottom, var(--color-border) 1px, transparent 1px)`,
                    backgroundSize: `100% ${HOUR_PX}px`,
                  }}
                  onPointerDown={(e) => startCreate(e, k)}
                  onPointerMove={(e) => onPointerMove(e)}
                  onPointerUp={endCreate}
                  onClick={tapCreate}
                  onPointerCancel={() => {
                    tap.current = null;
                    set(null);
                  }}
                >
                  {/* outside working hours */}
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bg-secondary/50" style={{ height: dayStart * HOUR_PX }} />
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 bg-secondary/50" style={{ height: (24 - dayEnd) * HOUR_PX }} />
                  {others.map((b, j) => (
                    <div
                      key={j}
                      title={`${b.name} is busy`}
                      aria-hidden="true"
                      className="pointer-events-none absolute right-0 w-1.5 rounded-sm bg-muted-foreground/40"
                      style={{ top: (b.from / 60) * HOUR_PX, height: Math.max(4, ((b.to - b.from) / 60) * HOUR_PX) }}
                    />
                  ))}
                  {items.map((x) => {
                    const ghosted = drag && drag.kind !== 'create' && drag.moved && drag.event === x.e;
                    const short = x.to - x.from <= 30;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        aria-label={`${x.e.title}, ${timeIn(x.e.startsAt, zone)} to ${timeIn(x.e.endsAt, zone)}${x.e.recurring ? ', repeats' : ''}`}
                        className={cn(
                          'absolute overflow-hidden rounded px-1.5 text-left text-xs outline-none ring-card hover:z-10 hover:ring-2 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring',
                          short ? 'flex items-center gap-1 py-0' : 'py-0.5',
                          multi && 'max-sm:px-0.5 max-sm:text-[10px] max-sm:leading-tight',
                          blockClasses(x.e, calendars),
                          editable(x.e) ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                          ghosted && 'opacity-40',
                        )}
                        style={{
                          top: (x.from / 60) * HOUR_PX + 1,
                          height: Math.max(18, ((x.to - x.from) / 60) * HOUR_PX - 2),
                          left: `calc(${(x.col / x.cols) * 100}% + 1px)`,
                          width: `calc(${(1 / x.cols) * 100}% - ${x.cols > 1 ? 3 : 6}px)`,
                        }}
                        onPointerDown={(e) => startMove(e, x.e, k, x.from, x.to, 'move')}
                        onPointerMove={(e) => onPointerMove(e)}
                        onPointerUp={(e) => endMove(e, x.e)}
                        onClick={(e) => {
                          // keyboard activation (pointer clicks are handled on pointer up)
                          if (e.detail === 0 || touched.current) onOpen(x.e, anchorOf(e.currentTarget));
                          else if (!editable(x.e)) onOpen(x.e, anchorOf(e.currentTarget));
                        }}
                      >
                        {!short && (
                          <span className={cn('block truncate text-[10px] tabular-nums opacity-75', multi && 'max-sm:hidden')}>
                            {timeIn(x.e.startsAt, zone)} – {timeIn(x.e.endsAt, zone)}
                          </span>
                        )}
                        <span className={cn('block truncate font-medium', multi && 'max-sm:whitespace-normal max-sm:break-words')}>
                          {x.e.kind === 'focus' && <Icon name="center_focus_strong" size={12} className="mr-0.5 inline align-[-2px]" />}
                          {x.e.title}
                          {x.e.recurring && <Icon name="repeat" size={11} className="ml-1 inline align-[-1px] opacity-70" />}
                        </span>
                        {!short && x.e.location && <span className={cn('block truncate opacity-75', multi && 'max-sm:hidden')}>{x.e.location}</span>}
                        {editable(x.e) && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                            onPointerDown={(e) => startMove(e, x.e, k, x.from, x.to, 'resize')}
                          />
                        )}
                      </button>
                    );
                  })}
                  {drag?.kind === 'create' && drag.day === k && (
                    <div
                      data-ghost
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-1 rounded border-l-[3px] border-primary bg-primary-subtle px-1.5 py-0.5 text-xs text-primary-subtle-foreground shadow-overlay"
                      style={{ top: (drag.from / 60) * HOUR_PX, height: Math.max(18, ((drag.to - drag.from) / 60) * HOUR_PX) }}
                    >
                      {minutesLabel(drag.from)} – {minutesLabel(drag.to)}
                    </div>
                  )}
                  {drag && drag.kind !== 'create' && drag.moved && targetDay(drag, days) === k && (
                    <div
                      aria-hidden="true"
                      className={cn('pointer-events-none absolute inset-x-1 rounded px-1.5 py-0.5 text-xs shadow-overlay', blockClasses(drag.event, calendars))}
                      style={ghostStyle(drag)}
                    >
                      <span className="block truncate font-medium">{drag.event.title}</span>
                      <span className="block opacity-80">{ghostLabel(drag)}</span>
                    </div>
                  )}
                  {k === nowWall.key && (
                    <div data-now-line aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-20 h-px bg-primary" style={{ top: (nowWall.minutes / 60) * HOUR_PX }} />
                  )}
                  {i === 0 && <span className="sr-only">Drag on empty time to create an event, or press C.</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const dayAfter = (k: string) => new Date(Date.parse(`${k}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function targetDay(d: Extract<Drag, { kind: 'move' | 'resize' }>, days: string[]) {
  return days[Math.max(0, Math.min(days.length - 1, days.indexOf(d.day) + d.dayShift))];
}

function ghostStyle(d: Extract<Drag, { kind: 'move' | 'resize' }>) {
  const from = d.kind === 'move' ? d.from + d.delta : d.from;
  const to = d.kind === 'move' ? d.to + d.delta : Math.max(d.from + 15, d.to + d.delta);
  return { top: (Math.max(0, from) / 60) * HOUR_PX, height: Math.max(18, ((to - from) / 60) * HOUR_PX) };
}

function ghostLabel(d: Extract<Drag, { kind: 'move' | 'resize' }>) {
  const from = d.kind === 'move' ? d.from + d.delta : d.from;
  const to = d.kind === 'move' ? d.to + d.delta : Math.max(d.from + 15, d.to + d.delta);
  return `${minutesLabel(Math.max(0, from))} – ${minutesLabel(Math.min(1440, to))}`;
}

/** A second column of hours in another zone, lined up with the first. */
function HourGutter({ zone, base, day }: { zone: string; base: string; day: string }) {
  const labels = Array.from({ length: 23 }, (_, i) => i + 1).map((h) => {
    const at = instantOf(day, h * 60, base);
    return { h, text: timeIn(at, zone) };
  });
  return (
    <div aria-hidden="true" className="relative border-r border-border">
      {labels.map((l) => (
        <span key={l.h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-faint-foreground" style={{ top: l.h * HOUR_PX }}>
          {l.text}
        </span>
      ))}
    </div>
  );
}

