'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  CheckField,
  cn,
  Heading,
  Icon,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useIsMobile,
} from '@company-brain/design-system';

import { asPickable, PeoplePicker } from '@/components/people/people-picker';
import { client, errorMessage, unwrap, type Member } from '@/lib/api';
import {
  busyBetween,
  deleteEvent,
  eventsBetween,
  getEvent,
  listCalendars,
  updateEvent,
  type CalendarEvent,
  type Scope,
} from '@/lib/calendar';
import { isoWeek } from '@/lib/calendar-load';
import { setWorkspaceCalendarDefaults, useCalendarPrefs } from '@/lib/calendar-prefs';
import { getWorkspaceSettings } from '@/lib/workspace';
import { browserZone, dayLabel, instantOf, keyAdd, monthKeys, todayKey, validZone, wall, weekStartKey } from '@/lib/calendar-time';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { shortcutBlocked } from '@/lib/task-nav';
import { useData } from '@/lib/use-data';
import { isFinished, myTasks } from '@/lib/work';

import { CalendarSettings, FocusPlanDialog, ShortcutsDialog } from './calendar-dialogs';
import { AnchoredPopover, ScopeDialog, toneOf, type Anchor, type ScopeAsk } from './calendar-ui';
import { EventPeek } from './event-peek';
import { AgendaView, MiniMonth, MonthView } from './month-view';
import { QuickCreate } from './quick-create';
import { TimeGrid, type DueTask, type Slot } from './time-grid';
import { TodayPanel } from './today-panel';

export type CalendarView = 'day' | 'week' | 'month' | 'agenda';
export type CalendarMode = 'all' | 'me' | 'teams';
const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'agenda', label: 'Agenda' },
];
const TITLES: Record<CalendarMode, string> = { all: 'Calendar', me: 'My calendar', teams: 'Team calendars' };
const isView = (v: unknown): v is CalendarView => typeof v === 'string' && VIEWS.some((x) => x.value === v);
const isKey = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

/**
 * The calendar: a sidebar with today at a glance, a small month and your calendars; a toolbar with
 * Day / Week / Month / Agenda; and the view itself, which shows how full each day is. "My calendar" shows
 * your own events and invitations; "Team calendars" the shared ones, with colleagues' busy times laid over.
 */
export function CalendarPage({ mode = 'all', initial = {} }: { mode?: CalendarMode; initial?: { view?: string; date?: string; event?: string } }) {
  const me = useMe();
  const router = useRouter();
  const [prefs, setPrefs] = useCalendarPrefs();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  // The workspace's working week is the default for anyone who hasn't set their own (ADR 0033 update).
  useEffect(() => {
    getWorkspaceSettings().then(setWorkspaceCalendarDefaults).catch(() => undefined);
  }, []);
  const profileZone = (me.user as { timeZone?: string | null }).timeZone;
  const zone = profileZone && validZone(profileZone) ? profileZone : browserZone();
  const today = todayKey(zone);

  const [view, setView] = useState<CalendarView>(isView(initial.view) ? initial.view : 'week');
  const [cursor, setCursor] = useState(() => (isKey(initial.date) ? initial.date : today));
  const [mini, setMini] = useState(cursor.slice(0, 7));
  const [peek, setPeek] = useState<{ occurrence: CalendarEvent; anchor: Anchor } | null>(null);
  const [quick, setQuick] = useState<{ slot: Slot; anchor: Anchor } | null>(null);
  const [scopeAsk, setScopeAsk] = useState<ScopeAsk | null>(null);
  const [settings, setSettings] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // A phone starts on the agenda, a list of what's coming, unless the address asked for a view.
  const mobile = useIsMobile();
  useEffect(() => {
    if (mobile && !isView(initial.view)) setView('agenda');
  }, [mobile, initial.view]);
  const [shortcuts, setShortcuts] = useState(false);
  const [focus, setFocus] = useState(false);

  // ---- what is on screen ---------------------------------------------------------------------
  const weekFirst = weekStartKey(cursor, prefs.weekStart);
  const gridDays = useMemo(() => {
    if (view === 'day') return [cursor];
    const all = Array.from({ length: 7 }, (_, i) => keyAdd(weekFirst, i));
    return prefs.showWeekends ? all : all.filter((k) => ![0, 6].includes(new Date(`${k}T12:00:00Z`).getUTCDay()));
  }, [view, cursor, weekFirst, prefs.showWeekends]);
  const monthDays = useMemo(() => monthKeys(cursor, prefs.weekStart), [cursor, prefs.weekStart]);
  const [fromKey, toKey] =
    view === 'month' ? [monthDays[0]!, keyAdd(monthDays[41]!, 1)] : view === 'agenda' ? [cursor, keyAdd(cursor, 30)] : view === 'day' ? [cursor, keyAdd(cursor, 1)] : [weekFirst, keyAdd(weekFirst, 7)];
  const from = instantOf(fromKey, 0, zone);
  const to = instantOf(toKey, 0, zone);

  const calendars = useData('calendar-list', () => listCalendars(), []);
  const events = useData(ready ? `calendar-events-${zone}-${fromKey}-${toKey}` : null, () => eventsBetween(from, to), []);
  const showTasks = prefs.showTasks && mode !== 'teams';
  const tasks = useData(ready && showTasks ? 'calendar-tasks' : null, () => myTasks(), []);
  const members = useData(mode === 'teams' ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const overlay = view === 'day' || view === 'week' ? prefs.people : [];
  const busy = useData(ready && mode === 'teams' && overlay.length > 0 ? `calendar-busy-${overlay.join(',')}-${fromKey}-${toKey}` : null, () => busyBetween(overlay, from.toISOString(), to.toISOString()), []);
  useRealtimeEvent((e) => {
    if (e.type === 'calendar.event_changed') void events.reload();
  });
  const reload = () => void events.reload();

  const allCalendars = Array.isArray(calendars.data) ? calendars.data : [];
  const shownCalendars = allCalendars.filter((c) => (mode === 'me' ? c.kind === 'personal' : mode === 'teams' ? c.kind !== 'personal' : true));
  const known = new Set(allCalendars.map((c) => c.id));
  const keep = (e: CalendarEvent) => {
    if (mode === 'me' && !(e.calendarKind === 'personal' || e.myResponse)) return false;
    if (mode === 'teams' && e.calendarKind === 'personal') return false;
    if (e.kind === 'out_of_office') return prefs.showAway;
    if (e.kind === 'focus' && !prefs.showFocus) return false;
    return !(known.has(e.calendarId) && prefs.hidden.includes(e.calendarId));
  };
  const visible = (Array.isArray(events.data) ? events.data : []).filter(keep);
  const due = useMemo(() => {
    const map = new Map<string, DueTask[]>();
    if (!showTasks) return map;
    for (const t of Array.isArray(tasks.data) ? tasks.data : []) if (t.dueDate && !isFinished(t.statusKind)) map.set(t.dueDate, [...(map.get(t.dueDate) ?? []), t]);
    return map;
  }, [tasks.data, showTasks]);

  // ---- the address: ?view=week&date=2026-03-10 (and ?event= from a notification) -------------
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    params.set('view', view);
    params.set('date', cursor);
    if (opened.current) params.delete('event');
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params}`);
  }, [ready, view, cursor]);
  const opened = useRef(false);
  useEffect(() => {
    const wanted = initial.event;
    if (!ready || !wanted || opened.current || !events.data) return;
    const hit = visible.find((e) => e.eventId === wanted) ?? (Array.isArray(events.data) ? events.data : []).find((e) => e.eventId === wanted);
    if (hit) {
      opened.current = true;
      setPeek({ occurrence: hit, anchor: centre() });
      return;
    }
    opened.current = true;
    getEvent(wanted)
      .then((d) => {
        const key = d.allDay ? d.startsAt.slice(0, 10) : wall(d.startsAt, zone).key;
        setCursor(key);
        setPeek({
          occurrence: { ...d, eventId: d.id, recurring: d.recurrence.freq !== 'none', attendeeCount: d.attendees.length },
          anchor: centre(),
        });
      })
      .catch(() => toast('That event no longer exists, or you can no longer see it.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, events.data]);

  // ---- moving around -------------------------------------------------------------------------
  const step = (dir: number) =>
    setCursor((c) => (view === 'month' ? shiftMonth(c, dir) : keyAdd(c, view === 'day' ? dir : 7 * dir)));
  const go = (key: string, v?: CalendarView) => {
    setCursor(key);
    setMini(key.slice(0, 7));
    if (v) setView(v);
  };
  useEffect(() => setMini(cursor.slice(0, 7)), [cursor]);

  const newHref = (slot?: Slot, title = '', calendarId = '') => {
    const p = new URLSearchParams();
    if (slot) {
      p.set('start', slot.startsAt);
      p.set('end', slot.endsAt);
      if (slot.allDay) p.set('allDay', '1');
    } else {
      const base = cursor === today ? Math.min(23, wall(new Date(), zone).minutes / 60 + 1) | 0 : prefs.dayStart;
      p.set('start', instantOf(cursor, base * 60, zone).toISOString());
      p.set('end', instantOf(cursor, base * 60 + 60, zone).toISOString());
    }
    if (title) p.set('title', title);
    if (calendarId) p.set('calendar', calendarId);
    return `/calendar/events/new?${p}`;
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (shortcutBlocked(e)) return;
      const k = e.key.toLowerCase();
      const views: Record<string, CalendarView> = { d: 'day', w: 'week', m: 'month', a: 'agenda' };
      if (views[k]) setView(views[k]!);
      else if (k === 't') go(todayKey(zone));
      else if (k === 'j' || k === 'n') step(1);
      else if (k === 'k' || k === 'p') step(-1);
      else if (k === 'c') router.push(newHref());
      else if (e.key === '?') setShortcuts(true);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- changing events -----------------------------------------------------------------------
  async function run(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast(done);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      reload();
    }
  }
  const occursAt = (e: CalendarEvent) => e.occursAt ?? e.startsAt;

  function move(e: CalendarEvent, startsAt: string, endsAt: string) {
    if (!e.recurring) {
      void run(() => updateEvent(e.eventId, { startsAt, endsAt }));
      return;
    }
    setScopeAsk({
      title: 'Change repeating event',
      action: 'Save',
      onPick: (scope) =>
        void run(async () => {
          if (scope !== 'all') return updateEvent(e.eventId, { startsAt, endsAt }, scope, occursAt(e));
          // the whole series moves by the same amount from its first date
          const d = await getEvent(e.eventId);
          const shift = Date.parse(startsAt) - Date.parse(e.startsAt);
          const stretch = Date.parse(endsAt) - Date.parse(e.endsAt);
          return updateEvent(
            e.eventId,
            { startsAt: new Date(Date.parse(d.startsAt) + shift).toISOString(), endsAt: new Date(Date.parse(d.endsAt) + stretch).toISOString() },
            'all',
          );
        }),
    });
  }
  function remove(e: CalendarEvent, scope?: Scope) {
    setPeek(null);
    void run(() => deleteEvent(e.eventId, scope, scope && scope !== 'all' ? occursAt(e) : undefined), 'Event deleted.');
  }
  function edit(e: CalendarEvent, scope?: Scope) {
    setPeek(null);
    const p = new URLSearchParams();
    if (scope && scope !== 'all') {
      p.set('scope', scope);
      p.set('occursAt', occursAt(e));
      p.set('start', e.startsAt);
      p.set('end', e.endsAt);
    }
    router.push(`/calendar/events/${e.eventId}${p.size ? `?${p}` : ''}`);
  }

  const open = (occurrence: CalendarEvent, anchor: Anchor) => {
    setQuick(null);
    setPeek({ occurrence, anchor });
  };
  const create = (slot: Slot, anchor: Anchor) => {
    setPeek(null);
    setQuick({ slot, anchor });
  };

  // ---- labels --------------------------------------------------------------------------------
  const title =
    view === 'day'
      ? dayLabel(cursor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : view === 'month'
        ? dayLabel(cursor, { month: 'long', year: 'numeric' })
        : view === 'agenda'
          ? `${dayLabel(fromKey, { day: 'numeric', month: 'short' })} – ${dayLabel(keyAdd(toKey, -1), { day: 'numeric', month: 'short', year: 'numeric' })}`
          : rangeLabel(gridDays[0]!, gridDays[gridDays.length - 1]!);
  const weekNote = view === 'month' ? '' : view === 'agenda' ? 'next 30 days' : `week ${isoWeek(view === 'day' ? cursor : gridDays[0]!)}`;
  const unit = view === 'day' ? 'day' : view === 'month' ? 'month' : view === 'agenda' ? 'period' : 'week';
  const onScreen = new Set(view === 'month' ? monthDays.filter((k) => k.startsWith(cursor.slice(0, 7))) : view === 'agenda' ? [] : gridDays);
  const weekdays = monthDays.slice(0, 7).map((k) => dayLabel(k, { weekday: 'short' }));
  const people = (Array.isArray(members.data) ? (members.data as Member[]) : []).filter(
    (m) => m.membershipId !== me.user.membershipId && m.status === 'active' && ((m as { kind?: string }).kind ?? 'member') === 'member',
  );

  // The sidebar's panels: beside the calendar on large screens, in a sheet (the Calendars button) on phones and tablets.
  const sidebar = (
    <>
        {mode !== 'teams' && (
          <TodayPanel
            events={visible}
            inRange={today >= fromKey && today < toKey}
            keep={keep}
            zone={zone}
            today={today}
            dayStart={prefs.dayStart}
            dayEnd={prefs.dayEnd}
            dueToday={due.get(today)?.length ?? 0}
            onOpen={open}
          />
        )}
        <MiniMonth month={mini} weekStart={prefs.weekStart} today={today} selected={onScreen} onMonth={setMini} onPick={(k) => go(k)} />
        <section aria-label={mode === 'teams' ? 'Shared calendars' : 'My calendars'} className="space-y-1.5">
          <Heading size="card">{mode === 'teams' ? 'Shared calendars' : mode === 'me' ? 'My calendar' : 'Calendars'}</Heading>
          {shownCalendars.map((c) => {
            const tone = toneOf(c.id, c.kind, allCalendars);
            const on = !prefs.hidden.includes(c.id);
            return (
              <label key={c.id} htmlFor={`cal-${c.id}`} className={cn('flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-secondary', on ? 'text-foreground' : 'text-muted-foreground')}>
                <Checkbox
                  id={`cal-${c.id}`}
                  checked={on}
                  onCheckedChange={(v) => setPrefs({ hidden: v === true ? prefs.hidden.filter((h) => h !== c.id) : [...prefs.hidden, c.id] })}
                />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-sm', tone.dot, !on && 'opacity-30')} />
              </label>
            );
          })}
        </section>
        <section aria-label="Also show" className="space-y-1.5">
          <Heading size="card">Also show</Heading>
          {mode !== 'teams' && (
            <CheckField id="cal-tasks" label="My task due dates">
              <Checkbox id="cal-tasks" checked={prefs.showTasks} onCheckedChange={(v) => setPrefs({ showTasks: v === true })} />
            </CheckField>
          )}
          <CheckField id="cal-away" label="Out of office">
            <Checkbox id="cal-away" checked={prefs.showAway} onCheckedChange={(v) => setPrefs({ showAway: v === true })} />
          </CheckField>
          <CheckField id="cal-focus" label="Focus time">
            <Checkbox id="cal-focus" checked={prefs.showFocus} onCheckedChange={(v) => setPrefs({ showFocus: v === true })} />
          </CheckField>
        </section>
        {mode === 'teams' && (
          <section aria-label="Colleagues' busy times" className="space-y-1.5">
            <Heading size="card">Busy times of</Heading>
            <p className="text-xs text-muted-foreground">Shown as grey bars in the day and week views. Only times, never what the event is.</p>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary" size="sm">
                  <Icon name="person_add" size={16} /> {prefs.people.length ? `${prefs.people.length} chosen` : 'Choose people'}
                </Button>
              </PopoverTrigger>
              <PopoverContent aria-label="Choose people" className="w-72 p-3">
                <PeoplePicker
                  people={asPickable(people)}
                  picked={prefs.people}
                  onChange={(ids) => setPrefs({ people: ids.slice(0, 20) })}
                  maxHeight="sm"
                  label="Busy times of"
                  emptyText="No one else here yet."
                />
              </PopoverContent>
            </Popover>
          </section>
        )}
        {mode !== 'teams' && (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => setFocus(true)}>
            <Icon name="center_focus_strong" size={16} /> Plan focus time
          </Button>
        )}
    </>
  );

  return (
    <Page
      title={TITLES[mode]}
      description={
        <span aria-live="polite">
          {title}
          {weekNote && <span className="text-muted-foreground"> · {weekNote}</span>}
        </span>
      }
      actions={
        <Button asChild size="sm">
          <Link href={newHref()}>
            <Icon name="add" size={16} /> New event
          </Link>
        </Button>
      }
      body="fill"
      bodyClassName="flex min-h-0"
    >
      {/* sidebar */}
      <aside aria-label="Calendar sidebar" className="hidden w-64 shrink-0 flex-col gap-5 overflow-y-auto border-r border-border px-4 py-4 lg:flex">
        {sidebar}
      </aside>

      {/* toolbar and view */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2 md:px-6">
          <div role="group" aria-label="Move through the calendar" className="mr-auto flex items-center rounded-md border border-border">
            <Button variant="ghost" size="icon-sm" className="rounded-r-none" aria-label={`Previous ${unit}`} onClick={() => step(-1)}>
              <Icon name="chevron_left" size={18} />
            </Button>
            <Button variant="ghost" size="sm" className="rounded-none border-x border-border" onClick={() => go(today)}>
              Today
            </Button>
            <Button variant="ghost" size="icon-sm" className="rounded-l-none" aria-label={`Next ${unit}`} onClick={() => step(1)}>
              <Icon name="chevron_right" size={18} />
            </Button>
          </div>
          <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Calendars and today" onClick={() => setSidebarOpen(true)}>
            <Icon name="side_navigation" size={18} />
          </Button>
          <div className="max-sm:order-last max-sm:w-full max-sm:overflow-x-auto">
            <Segmented label="View" value={view} options={VIEWS} onChange={setView} />
          </div>
          <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
            <SheetContent side="left" className="gap-0 p-0">
              <SheetHeader><SheetTitle>Calendars</SheetTitle></SheetHeader>
              <SheetBody className="flex flex-col gap-5 pb-6">{sidebar}</SheetBody>
            </SheetContent>
          </Sheet>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Calendar settings" onClick={() => setSettings(true)}>
                <Icon name="settings" size={18} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="touch:hidden" aria-label="Keyboard shortcuts" onClick={() => setShortcuts(true)}>
                <Icon name="keyboard" size={18} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Shortcuts (?)</TooltipContent>
          </Tooltip>
        </div>
        {(events.error || calendars.error) && (
          <p role="alert" className="px-6 py-2 text-sm text-destructive">
            {events.error ?? calendars.error}
          </p>
        )}
        {!ready ? (
          <div className="flex-1" />
        ) : view === 'month' ? (
          <MonthView
            days={monthDays}
            month={cursor.slice(0, 7)}
            zone={zone}
            events={visible}
            calendars={allCalendars}
            due={due}
            today={today}
            weekdays={weekdays}
            dayStart={prefs.dayStart}
            dayEnd={prefs.dayEnd}
            onOpen={open}
            onCreate={create}
            onMove={move}
            onPickDay={(k) => go(k, 'day')}
            onPickWeek={(k) => go(k, 'week')}
          />
        ) : view === 'agenda' ? (
          <AgendaView from={cursor} zone={zone} events={visible} calendars={allCalendars} due={due} today={today} dayStart={prefs.dayStart} dayEnd={prefs.dayEnd} onOpen={open} />
        ) : (
          <TimeGrid
            days={gridDays}
            zone={zone}
            secondZone={prefs.secondZone && validZone(prefs.secondZone) && prefs.secondZone !== zone ? prefs.secondZone : undefined}
            events={visible}
            calendars={allCalendars}
            due={due}
            busy={Array.isArray(busy.data) ? busy.data : []}
            dayStart={prefs.dayStart}
            dayEnd={prefs.dayEnd}
            today={today}
            onOpen={open}
            onCreate={create}
            onMove={move}
            onPickDay={(k) => go(k, 'day')}
          />
        )}
      </div>

      <AnchoredPopover anchor={peek?.anchor ?? null} onClose={() => setPeek(null)} label={peek?.occurrence.title ?? 'Event'}>
        {peek && (
          <EventPeek
            occurrence={peek.occurrence}
            zone={zone}
            calendars={allCalendars}
            meId={me.user.membershipId}
            onClose={() => setPeek(null)}
            onChanged={reload}
            onEdit={edit}
            onDelete={remove}
            ask={(a) => {
              setPeek(null);
              setScopeAsk(a);
            }}
          />
        )}
      </AnchoredPopover>
      <AnchoredPopover anchor={quick?.anchor ?? null} onClose={() => setQuick(null)} label="New event">
        {quick && (
          <QuickCreate
            slot={quick.slot}
            zone={zone}
            calendars={allCalendars}
            onClose={() => setQuick(null)}
            onSaved={reload}
            onMore={(slot, t, c) => router.push(newHref(slot, t, c))}
          />
        )}
      </AnchoredPopover>
      <ScopeDialog ask={scopeAsk} onClose={() => setScopeAsk(null)} />
      <CalendarSettings open={settings} prefs={prefs} onPrefs={setPrefs} zone={zone} onClose={() => setSettings(false)} />
      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      <FocusPlanDialog open={focus} zone={zone} prefs={prefs} onClose={() => setFocus(false)} onAdded={reload} />
    </Page>
  );
}

function centre(): Anchor {
  const w = typeof window === 'undefined' ? 800 : window.innerWidth;
  return { left: w / 2 - 176, top: 120, width: 0, height: 0 };
}

function rangeLabel(first: string, last: string) {
  if (first.slice(0, 7) === last.slice(0, 7)) return dayLabel(first, { month: 'long', year: 'numeric' });
  if (first.slice(0, 4) === last.slice(0, 4)) return `${dayLabel(first, { month: 'short' })} – ${dayLabel(last, { month: 'short', year: 'numeric' })}`;
  return `${dayLabel(first, { month: 'short', year: 'numeric' })} – ${dayLabel(last, { month: 'short', year: 'numeric' })}`;
}
