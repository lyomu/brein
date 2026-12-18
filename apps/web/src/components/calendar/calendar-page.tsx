'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, cn, Icon, Label } from '@company-brain/design-system';

import { client, unwrap } from '@/lib/api';
import {
  addDays,
  daysOf,
  dayKey,
  eventsBetween,
  listCalendars,
  monthGrid,
  sameDay,
  startOfMonth,
  startOfWeek,
  timeLabel,
  type CalendarEvent,
  type EventDetail,
} from '@/lib/calendar';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { isFinished, myTasks } from '@/lib/work';

import { EventView } from './event-detail';
import { EventForm, type FormStart } from './event-form';

type View = 'month' | 'week';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Calendar → My calendar: month and week views of your events, invitations and (optionally) task due dates. */
export function CalendarPage() {
  const me = useMe();
  const params = useSearchParams();
  const [cursor, setCursor] = useState(() => new Date());
  const [view, setView] = useState<View>('month');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [showTasks, setShowTasks] = useState(true);
  const [open, setOpen] = useState<CalendarEvent | null>(null);
  const [form, setForm] = useState<FormStart | null>(null);

  const days = useMemo(() => (view === 'month' ? monthGrid(cursor) : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i))), [cursor, view]);
  const from = days[0]!;
  const to = addDays(days[days.length - 1]!, 1);

  const calendars = useData('calendar-list', () => listCalendars(), []);
  const events = useData(`calendar-events-${dayKey(from)}-${dayKey(to)}`, () => eventsBetween(from, to), []);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const tasks = useData(showTasks ? 'calendar-tasks' : null, () => myTasks(), []);
  useRealtimeEvent((e) => {
    if (e.type === 'calendar.event_changed') void events.reload();
  });

  const known = new Set((calendars.data ?? []).map((c) => c.id));
  const visible = (events.data ?? []).filter((e) => !known.has(e.calendarId) || !hidden.has(e.calendarId));
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of visible) for (const k of daysOf(e)) map.set(k, [...(map.get(k) ?? []), e]);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events.data, hidden, calendars.data]);
  const due = useMemo(() => {
    const map = new Map<string, NonNullable<typeof tasks.data>>();
    if (!showTasks) return map;
    for (const t of tasks.data ?? []) if (t.dueDate && !isFinished(t.statusKind)) map.set(t.dueDate, [...(map.get(t.dueDate) ?? []), t]);
    return map;
  }, [tasks.data, showTasks]);

  // A notification links here with ?event=…; open it once its occurrence has loaded.
  const wanted = params.get('event');
  useEffect(() => {
    if (!wanted || open) return;
    const hit = (events.data ?? []).find((e) => e.eventId === wanted);
    if (hit) setOpen(hit);
  }, [wanted, events.data, open]);

  const label = view === 'month' ? cursor.toLocaleDateString([], { month: 'long', year: 'numeric' }) : `Week of ${startOfWeek(cursor).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}`;
  const step = (dir: number) => setCursor((c) => (view === 'month' ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, 7 * dir)));
  const today = new Date();
  const refresh = () => void events.reload();
  const edit = (e: EventDetail) => setForm({ event: e });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <h1 className="text-sm font-semibold text-foreground">Calendar</h1>
        <div className="ml-2 flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label={view === 'month' ? 'Previous month' : 'Previous week'} onClick={() => step(-1)}>
            <Icon name="chevron_left" size={18} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={view === 'month' ? 'Next month' : 'Next week'} onClick={() => step(1)}>
            <Icon name="chevron_right" size={18} />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setCursor(new Date())}>
            Today
          </Button>
        </div>
        <h2 aria-live="polite" className="text-sm font-medium text-foreground">
          {label}
        </h2>
        <div role="group" aria-label="View" className="ml-auto flex items-center gap-1">
          {(['month', 'week'] as const).map((v) => (
            <Button key={v} size="sm" variant={view === v ? 'primary' : 'secondary'} aria-pressed={view === v} onClick={() => setView(v)}>
              {v === 'month' ? 'Month' : 'Week'}
            </Button>
          ))}
          <Button size="sm" onClick={() => setForm({ day: sameDay(cursor, today) ? today : cursor })}>
            <Icon name="add" size={16} /> New event
          </Button>
        </div>
      </header>

      <div role="group" aria-label="Show on the calendar" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-1.5 text-xs">
        {(calendars.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center gap-1.5">
            <Checkbox
              id={`cal-${c.id}`}
              checked={!hidden.has(c.id)}
              onCheckedChange={(v) => setHidden((h) => { const n = new Set(h); if (v === true) n.delete(c.id); else n.add(c.id); return n; })}
            />
            <Label htmlFor={`cal-${c.id}`}>{c.name}</Label>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <Checkbox id="cal-tasks" checked={showTasks} onCheckedChange={(v) => setShowTasks(v === true)} />
          <Label htmlFor="cal-tasks">My task due dates</Label>
        </div>
      </div>
      {(events.error || calendars.error) && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {events.error ?? calendars.error}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="grid grid-cols-7 gap-px text-xs text-muted-foreground" aria-hidden="true">
          {WEEKDAYS.map((d) => (
            <div key={d} className="px-2 pb-1">
              {d}
            </div>
          ))}
        </div>
        <ol aria-label={label} className="grid grid-cols-7 gap-px overflow-hidden rounded-md border border-border bg-border">
          {days.map((d) => {
            const k = dayKey(d);
            const list = byDay.get(k) ?? [];
            const tdue = due.get(k) ?? [];
            const limit = view === 'month' ? 3 : 99;
            const outside = view === 'month' && d.getMonth() !== cursor.getMonth();
            const full = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
            return (
              <li key={k} className={cn('flex flex-col gap-0.5 bg-card p-1', view === 'month' ? 'min-h-24' : 'min-h-64', outside && 'bg-secondary/40')}>
                <button
                  type="button"
                  aria-label={`${full}, add an event`}
                  onClick={() => setForm({ day: d })}
                  className={cn(
                    'self-start rounded-sm px-1.5 text-xs font-medium hover:bg-secondary',
                    sameDay(d, today) ? 'bg-primary text-primary-foreground hover:bg-primary' : outside ? 'text-muted-foreground' : 'text-foreground',
                  )}
                >
                  {d.getDate()}
                </button>
                <ul className="flex flex-col gap-0.5">
                  {list.slice(0, limit).map((e) => (
                    <li key={`${e.eventId}-${e.startsAt}`}>
                      <button
                        type="button"
                        onClick={() => setOpen(e)}
                        className={cn(
                          'flex w-full items-center gap-1 truncate rounded-sm border-l-2 bg-secondary px-1 py-0.5 text-left text-xs text-foreground hover:bg-secondary/70',
                          e.calendarKind === 'personal' ? 'border-primary' : 'border-muted-foreground',
                          e.myResponse === 'declined' && 'line-through opacity-60',
                        )}
                      >
                        <span className="shrink-0 text-muted-foreground">{timeLabel(e)}</span>
                        <span className="truncate">{e.title}</span>
                        {e.recurring && <Icon name="repeat" size={12} className="shrink-0 text-muted-foreground" />}
                      </button>
                    </li>
                  ))}
                  {list.length > limit && <li className="px-1 text-xs text-muted-foreground">+{list.length - limit} more</li>}
                  {tdue.slice(0, limit).map((t) => (
                    <li key={t.id}>
                      <Link href={`/work/projects/${t.projectId}?task=${t.id}`} className="flex items-center gap-1 truncate rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:bg-secondary">
                        <Icon name="flag" size={12} className="shrink-0" />
                        <span className="truncate">
                          {t.key} {t.title}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>

      <EventView occurrence={open} onClose={() => setOpen(null)} onEdit={edit} onChanged={refresh} />
      <EventForm start={form} calendars={calendars.data ?? []} members={members.data ?? []} meId={me.user.membershipId} onClose={() => setForm(null)} onSaved={refresh} />
    </div>
  );
}
