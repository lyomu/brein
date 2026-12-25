'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  CheckField,
  cn,
  Dropdown,
  Field,
  Heading,
  Icon,
  Input,
  Label,
  Page,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap, type Member } from '@/lib/api';
import {
  busyBetween,
  createEvent,
  describeRepeat,
  getEvent,
  listCalendars,
  listRooms,
  REMINDER_CHOICES,
  reminderLabel,
  suggestTimes,
  updateEvent,
  WEEK_DAYS,
  type Block,
  type EventDetail,
  type PersonBusy,
  type Recurrence,
  type Scope,
} from '@/lib/calendar';
import { useCalendarPrefs } from '@/lib/calendar-prefs';
import { allZones, browserZone, dayLabel, hourLabel, instantOf, keyAdd, minutesLabel, segments, timeIn, validZone, wall } from '@/lib/calendar-time';
import { makeMeeting } from '@/lib/planning';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { RepeatDialog } from './calendar-dialogs';

export interface EditorParams {
  scope?: string;
  occursAt?: string;
  start?: string;
  end?: string;
  allDay?: string;
  title?: string;
  calendar?: string;
  meeting?: string;
}

const NONE: Recurrence = { freq: 'none', interval: 1, until: null, count: null, byDay: [], monthMode: 'day' };
const TIMES = Array.from({ length: 96 }, (_, i) => i * 15);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

type Form = {
  title: string;
  description: string;
  location: string;
  videoUrl: string;
  allDay: boolean;
  startDate: string;
  startMin: number;
  endDate: string;
  endMin: number;
  zone: string;
  recurrence: Recurrence;
  calendarId: string;
  roomId: string;
  attendees: string[];
  guests: { email: string; name: string }[];
  reminders: number[];
};

function fromTimes(startsAt: string, endsAt: string, allDay: boolean, zone: string) {
  if (allDay) return { startDate: startsAt.slice(0, 10), startMin: 9 * 60, endDate: keyAdd(endsAt.slice(0, 10), -1) < startsAt.slice(0, 10) ? startsAt.slice(0, 10) : keyAdd(endsAt.slice(0, 10), -1), endMin: 10 * 60 };
  const s = wall(startsAt, zone);
  const e = wall(endsAt, zone);
  return { startDate: s.key, startMin: s.minutes, endDate: e.minutes === 0 && e.key > s.key ? keyAdd(e.key, -1) : e.key, endMin: e.minutes === 0 && e.key > s.key ? 1440 - 15 : e.minutes };
}

/**
 * The full event editor, in the manner of Outlook: the details on the left, a scheduling assistant
 * with everyone's busy times on the right. With scope "this", only this date's time, title, place,
 * notes and link can change; the rest belongs to the whole series.
 */
export function EventEditor({ eventId, params }: { eventId?: string; params: EditorParams }) {
  const me = useMe();
  const router = useRouter();
  const [prefs] = useCalendarPrefs();
  const profileZone = (me.user as { timeZone?: string | null }).timeZone;
  const viewerZone = profileZone && validZone(profileZone) ? profileZone : browserZone();
  const scope: Scope | undefined = params.scope === 'this' || params.scope === 'following' ? params.scope : undefined;
  const one = scope === 'this';

  const detail = useData(eventId ? `event-${eventId}` : null, () => getEvent(eventId!), null as EventDetail | null);
  const calendars = useData('calendar-list', () => listCalendars(), []);
  const rooms = useData('calendar-rooms', () => listRooms(), []);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);

  // fill the form once: from the event, or from the slot that was picked
  useEffect(() => {
    if (form) return;
    if (eventId) {
      const d = detail.data;
      if (!d || d.id !== eventId) return;
      const zone = d.timeZone && validZone(d.timeZone) ? d.timeZone : viewerZone;
      const times = scope && params.start && params.end ? fromTimes(params.start, params.end, d.allDay, zone) : fromTimes(d.startsAt, d.endsAt, d.allDay, zone);
      setForm({
        title: d.title,
        description: d.description,
        location: d.location,
        videoUrl: d.videoUrl ?? '',
        allDay: d.allDay,
        ...times,
        zone,
        recurrence: { ...NONE, ...d.recurrence, byDay: d.recurrence.byDay ?? [], monthMode: d.recurrence.monthMode ?? 'day' },
        calendarId: d.calendarId,
        roomId: d.roomId ?? '',
        attendees: d.attendees.map((a) => a.membershipId).filter((m) => m !== me.user.membershipId),
        guests: (d.guests ?? []).map((g) => ({ email: g.email, name: g.name })),
        reminders: d.reminders ?? [10],
      });
      return;
    }
    const allDay = params.allDay === '1';
    const start = params.start && !Number.isNaN(Date.parse(params.start)) ? params.start : instantOf(wall(new Date(), viewerZone).key, (prefs.dayStart + 0) * 60, viewerZone).toISOString();
    const end = params.end && Date.parse(params.end) > Date.parse(start) ? params.end : new Date(Date.parse(start) + 3_600_000).toISOString();
    setForm({
      title: params.title ?? '',
      description: '',
      location: '',
      videoUrl: '',
      allDay,
      ...fromTimes(start, end, allDay, viewerZone),
      zone: viewerZone,
      recurrence: NONE,
      calendarId: params.calendar ?? '',
      roomId: '',
      attendees: [],
      guests: [],
      reminders: [10],
    });
  }, [eventId, detail.data, form, scope, params, viewerZone, me.user.membershipId, prefs.dayStart]);

  if (eventId && detail.error) {
    return (
      <Page title="Event">
        <p role="alert" className="text-sm text-destructive">
          {detail.error}
        </p>
      </Page>
    );
  }
  if (!form) return <Page title={eventId ? 'Edit event' : 'New event'}>{null}</Page>;
  if (eventId && detail.data && !detail.data.canEdit) {
    return (
      <Page title={detail.data.title}>
        <p className="text-sm text-body">You can see this event but not change it.</p>
      </Page>
    );
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const people = (Array.isArray(members.data) ? (members.data as Member[]) : []).filter(
    (m) => m.membershipId !== me.user.membershipId && m.status === 'active' && ((m as { kind?: string }).kind ?? 'member') === 'member',
  );
  const startsAt = form.allDay ? `${form.startDate}T00:00:00.000Z` : instantOf(form.startDate, form.startMin, form.zone).toISOString();
  const endsAt = form.allDay ? `${keyAdd(form.endDate, 1)}T00:00:00.000Z` : instantOf(form.endDate, form.endMin, form.zone).toISOString();
  const valid = form.title.trim() !== '' && Date.parse(endsAt) > Date.parse(startsAt) && (!form.videoUrl.trim() || form.videoUrl.trim().startsWith('https://'));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form || !valid) return;
    setBusy(true);
    try {
      const shared = { title: form.title.trim(), description: form.description, location: form.location, startsAt, endsAt, videoUrl: form.videoUrl.trim() };
      const full = {
        ...shared,
        allDay: form.allDay,
        ...(form.allDay ? {} : { timeZone: form.zone }),
        recurrence: {
          freq: form.recurrence.freq,
          interval: form.recurrence.interval,
          until: form.recurrence.freq === 'none' ? null : form.recurrence.until,
          count: form.recurrence.freq === 'none' ? null : form.recurrence.count ?? null,
          byDay: form.recurrence.freq === 'weekly' ? form.recurrence.byDay ?? [] : [],
          monthMode: form.recurrence.freq === 'monthly' ? form.recurrence.monthMode ?? 'day' : 'day',
        },
        attendeeIds: form.attendees,
        ...(form.roomId ? { roomId: form.roomId } : eventId ? { clearRoom: true } : {}),
        reminders: form.reminders,
        guests: form.guests.map((g) => ({ email: g.email, ...(g.name ? { name: g.name } : {}) })),
      };
      let saved: EventDetail;
      if (eventId) {
        saved = await updateEvent(eventId, one ? shared : full, scope, scope ? params.occursAt : undefined);
      } else {
        const { videoUrl, ...rest } = full;
        saved = await createEvent({ ...rest, ...(videoUrl ? { videoUrl } : {}), calendarId: form.calendarId || undefined });
      }
      if (params.meeting === '1') {
        await makeMeeting(saved.id);
        router.push(`/calendar/meetings/${saved.id}`);
      } else {
        toast(eventId ? 'Event saved.' : 'Event created.');
        router.push(`/calendar?view=week&date=${form.startDate}`);
      }
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const writable = (Array.isArray(calendars.data) ? calendars.data : []).filter((c) => c.canEdit && c.kind !== 'personal');
  const timeOptions = TIMES.map((m) => ({ value: String(m), label: minutesLabel(m) }));
  const endOptions = TIMES.filter((m) => form.endDate !== form.startDate || m > form.startMin).map((m) => {
    const length = form.endDate === form.startDate ? m - form.startMin : null;
    return { value: String(m), label: `${minutesLabel(m)}${length !== null ? ` (${length < 60 ? `${length} min` : `${+(length / 60).toFixed(2)} h`})` : ''}` };
  });

  function moveStart(date: string, minutes: number) {
    if (!form) return;
    // keep the length when the start moves, as calendar apps do
    const length = Date.parse(endsAt) - Date.parse(startsAt);
    const s = form.allDay ? `${date}T00:00:00.000Z` : instantOf(date, minutes, form.zone).toISOString();
    const t = fromTimes(s, new Date(Date.parse(s) + length).toISOString(), form.allDay, form.zone);
    set(t);
  }

  return (
    <Page
      title={eventId ? (one ? 'Edit this date' : scope === 'following' ? 'Edit this and following' : 'Edit event') : params.meeting === '1' ? 'New meeting' : 'New event'}
      breadcrumb={
        <Link href="/calendar" className="text-sm text-muted-foreground hover:underline">
          Calendar
        </Link>
      }
    >
      <form onSubmit={save} className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <Field id="ev-title" label="Title">
            <Input id="ev-title" value={form.title} maxLength={200} autoFocus required placeholder="Add a title" className="text-lg" onChange={(e) => set({ title: e.target.value })} />
          </Field>
          {one && <p className="rounded-md bg-info-subtle px-3 py-2 text-sm text-info-subtle-foreground">Only this date changes. To change who is invited, the repeat or the calendar, edit all events.</p>}

          <section aria-label="When" className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <Field id="ev-start-date" label="Starts" className="w-40">
                <Input id="ev-start-date" type="date" value={form.startDate} required onChange={(e) => e.target.value && moveStart(e.target.value, form.startMin)} />
              </Field>
              {!form.allDay && <Dropdown aria-label="Start time" className="w-32" value={String(form.startMin)} onChange={(v) => moveStart(form.startDate, Number(v))} options={timeOptions} />}
              <span className="pb-2 text-sm text-muted-foreground">to</span>
              {!form.allDay && <Dropdown aria-label="End time" className="w-40" value={String(form.endMin)} onChange={(v) => set({ endMin: Number(v) })} options={endOptions.length ? endOptions : timeOptions} />}
              <Field id="ev-end-date" label="Ends" className="w-40">
                <Input id="ev-end-date" type="date" value={form.endDate} min={form.startDate} required onChange={(e) => e.target.value && set({ endDate: e.target.value })} />
              </Field>
            </div>
            {!one && (
              <div className="flex flex-wrap items-center gap-4">
                <CheckField id="ev-allday" label="All day">
                  <Checkbox id="ev-allday" checked={form.allDay} onCheckedChange={(v) => set({ allDay: v === true })} />
                </CheckField>
                {!form.allDay && (
                  <div className="flex items-center gap-2">
                    <Label htmlFor="ev-zone" className="text-xs text-muted-foreground">
                      Time zone
                    </Label>
                    <Dropdown id="ev-zone" size="sm" className="w-56" value={form.zone} onChange={(v) => set({ zone: v })} options={allZones().map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} />
                  </div>
                )}
              </div>
            )}
            {!one && <RepeatPicker form={form} onChange={(r) => set({ recurrence: r })} onCustom={() => setRepeatOpen(true)} />}
            {!form.allDay && form.zone !== viewerZone && (
              <p className="text-xs text-muted-foreground">
                For you: {timeIn(startsAt, viewerZone)} – {timeIn(endsAt, viewerZone)} ({viewerZone})
              </p>
            )}
          </section>

          {!one && (
            <section aria-label="People" className="space-y-3">
              <Heading size="card">People</Heading>
              <PeoplePicker people={people} chosen={form.attendees} onChange={(attendees) => set({ attendees })} />
              <GuestList guests={form.guests} onChange={(guests) => set({ guests })} />
            </section>
          )}

          <section aria-label="Where" className="grid gap-4 sm:grid-cols-2">
            <Field id="ev-video" label="Call link" hint="An https:// link to Zoom, Meet, Teams or similar.">
              <Input id="ev-video" type="url" value={form.videoUrl} maxLength={500} placeholder="https://" onChange={(e) => set({ videoUrl: e.target.value })} />
            </Field>
            <Field id="ev-place" label="Place">
              <Input id="ev-place" value={form.location} maxLength={200} onChange={(e) => set({ location: e.target.value })} />
            </Field>
            {!one && (
              <Field id="ev-room" label="Room">
                <Dropdown
                  id="ev-room"
                  value={form.roomId}
                  onChange={(v) => set({ roomId: v })}
                  options={[
                    { value: '', label: 'No room' },
                    ...(Array.isArray(rooms.data) ? rooms.data : [])
                      .filter((r) => r.active || r.id === form.roomId)
                      .map((r) => ({ value: r.id, label: `${r.name}${r.capacity ? ` (${r.capacity} seats)` : ''}` })),
                  ]}
                />
              </Field>
            )}
            {!one && !eventId && writable.length > 0 && (
              <Field id="ev-cal" label="Calendar">
                <Dropdown id="ev-cal" value={form.calendarId} onChange={(v) => set({ calendarId: v })} options={[{ value: '', label: 'My calendar' }, ...writable.map((c) => ({ value: c.id, label: c.name }))]} />
              </Field>
            )}
          </section>

          {!one && <ReminderPicker reminders={form.reminders} onChange={(reminders) => set({ reminders })} />}

          <Field id="ev-desc" label="Notes">
            <Textarea id="ev-desc" value={form.description} rows={5} maxLength={5000} onChange={(e) => set({ description: e.target.value })} />
          </Field>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={() => router.back()}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {eventId ? 'Save' : 'Create event'}
            </Button>
          </div>
        </div>

        <SchedulingAssistant
          form={form}
          meId={me.user.membershipId}
          meName={me.user.name}
          people={people}
          eventId={eventId}
          dayStart={prefs.dayStart}
          dayEnd={prefs.dayEnd}
          startsAt={startsAt}
          endsAt={endsAt}
          onPick={(slot) => set(fromTimes(slot.startsAt, slot.endsAt, false, form.zone))}
        />
      </form>
      <RepeatDialog open={repeatOpen} startKey={form.startDate} value={form.recurrence} onClose={() => setRepeatOpen(false)} onSave={(r) => set({ recurrence: r })} />
    </Page>
  );
}

// ---- Repeat ------------------------------------------------------------------------------------

function RepeatPicker({ form, onChange, onCustom }: { form: Form; onChange: (r: Recurrence) => void; onCustom: () => void }) {
  const date = new Date(`${form.startDate}T12:00:00Z`);
  const day = WEEK_DAYS[(date.getUTCDay() + 6) % 7]!;
  const weekday = dayLabel(form.startDate, { weekday: 'long' });
  const nth = Math.floor((date.getUTCDate() - 1) / 7);
  const isLast = new Date(date.getTime() + 7 * 86_400_000).getUTCMonth() !== date.getUTCMonth();
  const presets: { value: string; label: string; rule: Recurrence }[] = [
    { value: 'none', label: 'Does not repeat', rule: NONE },
    { value: 'daily', label: 'Every day', rule: { ...NONE, freq: 'daily' } },
    { value: 'weekly', label: `Weekly on ${weekday}`, rule: { ...NONE, freq: 'weekly', byDay: [day] } },
    { value: 'weekdays', label: 'Every weekday (Monday to Friday)', rule: { ...NONE, freq: 'weekly', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'] } },
    { value: 'monthly-day', label: `Monthly on day ${date.getUTCDate()}`, rule: { ...NONE, freq: 'monthly', monthMode: 'day' } },
    ...(nth < 4 ? [{ value: 'monthly-weekday', label: `Monthly on the ${['first', 'second', 'third', 'fourth'][nth]} ${weekday}`, rule: { ...NONE, freq: 'monthly' as const, monthMode: 'weekday' as const } }] : []),
    ...(isLast ? [{ value: 'monthly-last', label: `Monthly on the last ${weekday}`, rule: { ...NONE, freq: 'monthly' as const, monthMode: 'last' as const } }] : []),
    { value: 'yearly', label: `Every year on ${dayLabel(form.startDate, { day: 'numeric', month: 'long' })}`, rule: { ...NONE, freq: 'yearly' } },
  ];
  const same = (a: Recurrence, b: Recurrence) =>
    a.freq === b.freq &&
    a.interval === b.interval &&
    !a.until === !b.until &&
    !a.count === !b.count &&
    (a.freq !== 'weekly' || [...(a.byDay ?? [])].sort().join() === [...(b.byDay?.length ? b.byDay : [day])].sort().join()) &&
    (a.freq !== 'monthly' || (a.monthMode ?? 'day') === (b.monthMode ?? 'day'));
  const match = presets.find((p) => same(p.rule, form.recurrence))?.value ?? 'current';
  const options = [
    ...presets.map((p) => ({ value: p.value, label: p.label })),
    ...(match === 'current' ? [{ value: 'current', label: describeRepeat(form.recurrence, form.startDate) }] : []),
    { value: 'custom', label: 'Custom…' },
  ];
  return (
    <div className="flex items-center gap-2">
      <Icon name="repeat" size={18} className="text-muted-foreground" />
      <Dropdown
        aria-label="Repeats"
        className="w-80"
        value={match}
        onChange={(v) => {
          if (v === 'custom') onCustom();
          else if (v !== 'current') onChange(presets.find((p) => p.value === v)!.rule);
        }}
        options={options}
      />
    </div>
  );
}

// ---- People ------------------------------------------------------------------------------------

function PeoplePicker({ people, chosen, onChange }: { people: Member[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) => chosen.includes(p.membershipId) || p.name.toLowerCase().includes(q.toLowerCase()) || p.email.toLowerCase().includes(q.toLowerCase()));
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs text-muted-foreground">Invite people from your workspace</legend>
      <Input aria-label="Find people" placeholder="Find people" value={q} onChange={(e) => setQ(e.target.value)} className="h-8" />
      <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border border-border p-2">
        {people.length === 0 && <p className="text-xs text-muted-foreground">No one else to invite yet.</p>}
        {shown.map((m) => (
          <div key={m.membershipId} className="flex items-center gap-2">
            <Checkbox
              id={`ev-att-${m.membershipId}`}
              checked={chosen.includes(m.membershipId)}
              onCheckedChange={(v) => onChange(v === true ? [...chosen, m.membershipId] : chosen.filter((a) => a !== m.membershipId))}
            />
            <Label htmlFor={`ev-att-${m.membershipId}`}>{m.name}</Label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function GuestList({ guests, onChange }: { guests: { email: string; name: string }[]; onChange: (g: { email: string; name: string }[]) => void }) {
  const [email, setEmail] = useState('');
  const ok = EMAIL.test(email.trim()) && !guests.some((g) => g.email.toLowerCase() === email.trim().toLowerCase());
  const add = () => {
    if (!ok || guests.length >= 50) return;
    onChange([...guests, { email: email.trim(), name: '' }]);
    setEmail('');
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor="ev-guest" className="text-xs text-muted-foreground">
        Guests from outside (by email; they get an invitation with a calendar file)
      </Label>
      <div className="flex gap-2">
        <Input
          id="ev-guest"
          type="email"
          className="h-8"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" size="sm" variant="secondary" disabled={!ok} onClick={add}>
          Add guest
        </Button>
      </div>
      {guests.length > 0 && (
        <ul aria-label="Guests from outside" className="flex flex-wrap gap-1">
          {guests.map((g) => (
            <li key={g.email} className="flex items-center gap-1 rounded-full bg-secondary py-0.5 pl-2.5 pr-1 text-xs text-foreground">
              {g.email}
              <button type="button" aria-label={`Remove ${g.email}`} className="grid size-5 place-items-center rounded-full hover:bg-card" onClick={() => onChange(guests.filter((x) => x !== g))}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReminderPicker({ reminders, onChange }: { reminders: number[]; onChange: (r: number[]) => void }) {
  const left = REMINDER_CHOICES.filter((c) => !reminders.includes(c));
  return (
    <section aria-label="Reminders" className="space-y-1.5">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon name="notifications" size={16} /> Reminders, for everyone going (each person can turn them off)
      </p>
      <ul className="flex flex-wrap items-center gap-1">
        {[...reminders].sort((a, b) => a - b).map((m) => (
          <li key={m} className="flex items-center gap-1 rounded-full bg-secondary py-0.5 pl-2.5 pr-1 text-xs text-foreground">
            {reminderLabel(m)}
            <button type="button" aria-label={`Remove the reminder ${reminderLabel(m).toLowerCase()}`} className="grid size-5 place-items-center rounded-full hover:bg-card" onClick={() => onChange(reminders.filter((r) => r !== m))}>
              <Icon name="close" size={12} />
            </button>
          </li>
        ))}
        {reminders.length < 5 && left.length > 0 && (
          <li>
            <Dropdown aria-label="Add a reminder" size="sm" quiet value="" onChange={(v) => v && onChange([...reminders, Number(v)])} options={[{ value: '', label: 'Add a reminder' }, ...left.map((m) => ({ value: String(m), label: reminderLabel(m) }))]} />
          </li>
        )}
      </ul>
    </section>
  );
}

// ---- Scheduling assistant ----------------------------------------------------------------------

function SchedulingAssistant({
  form,
  meId,
  meName,
  people,
  eventId,
  dayStart,
  dayEnd,
  startsAt,
  endsAt,
  onPick,
}: {
  form: Form;
  meId: string;
  meName: string;
  people: Member[];
  eventId?: string;
  dayStart: number;
  dayEnd: number;
  startsAt: string;
  endsAt: string;
  onPick: (slot: Block) => void;
}) {
  const ids = useMemo(() => [meId, ...form.attendees], [meId, form.attendees]);
  const [rows, setRows] = useState<PersonBusy[]>([]);
  const [slots, setSlots] = useState<Block[] | null>(null);
  const first = Math.max(0, Math.min(dayStart - 1, wall(startsAt, form.zone).minutes / 60 - 1) | 0);
  const last = Math.min(24, Math.max(dayEnd + 1, Math.ceil(wall(endsAt, form.zone).minutes / 60) + 1));
  const span = (last - first) * 60;

  useEffect(() => {
    if (form.allDay) return;
    let live = true;
    const t = setTimeout(() => {
      busyBetween(ids, instantOf(form.startDate, 0, form.zone).toISOString(), instantOf(keyAdd(form.startDate, 1), 0, form.zone).toISOString(), eventId)
        .then((r) => live && setRows(r))
        .catch(() => undefined);
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ids, form.startDate, form.zone, form.allDay, eventId]);

  const nameOf = (id: string) => (id === meId ? `${meName} (you)` : people.find((p) => p.membershipId === id)?.name ?? 'Someone');
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  const clashes = rows.filter((r) => r.membershipId !== meId && r.busy.some((b) => Date.parse(b.startsAt) < e && Date.parse(b.endsAt) > s)).map((r) => r.name);
  const pos = (from: number, to: number) => ({ left: `${((from - first * 60) / span) * 100}%`, width: `${Math.max(0.5, ((to - from) / span) * 100)}%` });
  const chosen = segments(startsAt, endsAt, form.zone).find((x) => x.key === form.startDate);

  async function findTime() {
    const minutes = Math.max(15, Math.round((e - s) / 60_000));
    const begin = new Date(Math.max(Date.now(), s));
    try {
      setSlots(await suggestTimes(ids, minutes, begin.toISOString(), new Date(begin.getTime() + 14 * 86_400_000).toISOString()));
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <aside aria-label="Scheduling assistant" className="space-y-3 lg:sticky lg:top-0 lg:self-start">
      <Heading size="card">Scheduling assistant</Heading>
      {form.allDay ? (
        <p className="text-sm text-muted-foreground">All-day events don&apos;t need a time everyone is free.</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{dayLabel(form.startDate, { weekday: 'long', day: 'numeric', month: 'long' })}, busy times only</p>
          <div className="rounded-md border border-border p-2">
            <div className="relative ml-24 h-4 text-[10px] text-muted-foreground" aria-hidden="true">
              {Array.from({ length: last - first + 1 }, (_, i) => first + i)
                .filter((h, i) => i % 2 === 0)
                .map((h) => (
                  <span key={h} className="absolute -translate-x-1/2" style={{ left: `${((h - first) / (last - first)) * 100}%` }}>
                    {hourLabel(h)}
                  </span>
                ))}
            </div>
            <ul className="space-y-1">
              {ids.map((id) => {
                const r = rows.find((x) => x.membershipId === id);
                return (
                  <li key={id} className="flex items-center gap-2">
                    <span className="w-22 shrink-0 truncate text-xs text-foreground">{nameOf(id)}</span>
                    <div className="relative h-5 flex-1 overflow-hidden rounded-sm bg-secondary">
                      {(r?.busy ?? []).flatMap((b, i) =>
                        segments(b.startsAt, b.endsAt, form.zone)
                          .filter((x) => x.key === form.startDate)
                          .map((x) => <span key={`${i}-${x.from}`} className="absolute inset-y-0 bg-muted-foreground/50" style={pos(Math.max(x.from, first * 60), Math.min(x.to, last * 60))} />),
                      )}
                      {chosen && <span aria-hidden="true" className="absolute inset-y-0 border-x-2 border-primary bg-primary/15" style={pos(Math.max(chosen.from, first * 60), Math.min(chosen.to, last * 60))} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          {clashes.length > 0 && (
            <p role="status" className={cn('text-sm text-destructive')}>
              {clashes.join(', ')} {clashes.length === 1 ? 'is' : 'are'} busy at this time.
            </p>
          )}
          {form.attendees.length > 0 && (
            <div className="space-y-1">
              <Button type="button" variant="secondary" size="sm" onClick={() => void findTime()}>
                Find a time everyone is free
              </Button>
              {slots !== null && slots.length === 0 && <p className="text-xs text-muted-foreground">No common free time in the next two weeks.</p>}
              {slots !== null && slots.length > 0 && (
                <ul aria-label="Free times" className="flex flex-wrap gap-1">
                  {slots.map((slot) => (
                    <li key={slot.startsAt}>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onPick(slot);
                          setSlots(null);
                        }}
                      >
                        {dayLabel(wall(slot.startsAt, form.zone).key, { weekday: 'short', day: 'numeric', month: 'short' })}, {timeIn(slot.startsAt, form.zone)}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}
