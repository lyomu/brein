'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage, type Member } from '@/lib/api';
import { useData } from '@/lib/use-data';
import {
  busyBetween,
  createEvent,
  dayKey,
  fromLocalInput,
  listRooms,
  suggestTimes,
  toLocalInput,
  updateEvent,
  type Block,
  type CalendarInfo,
  type EventDetail,
  type Freq,
} from '@/lib/calendar';

/** The values the form starts with: an existing event, or a new one on a chosen day. */
export type FormStart = { event: EventDetail } | { day: Date };

const FREQ_LABEL: Record<Freq, string> = { none: 'Does not repeat', daily: 'Every day', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
const UNIT: Record<Freq, string> = { none: '', daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years' };

/** Create or change an event. Changing repeats applies to the whole series. */
export function EventForm({
  start,
  calendars,
  members,
  meId,
  onClose,
  onSaved,
}: {
  start: FormStart | null;
  calendars: CalendarInfo[];
  members: Member[];
  meId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={start !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">{start && <FormBody start={start} calendars={calendars} members={members} meId={meId} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  );
}

function defaults(start: FormStart) {
  if ('event' in start) {
    const e = start.event;
    return {
      title: e.title,
      description: e.description,
      location: e.location,
      allDay: e.allDay,
      from: e.allDay ? e.startsAt.slice(0, 10) : toLocalInput(e.startsAt),
      to: e.allDay ? new Date(new Date(`${e.endsAt.slice(0, 10)}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10) : toLocalInput(e.endsAt),
      freq: e.recurrence.freq,
      interval: e.recurrence.interval,
      until: e.recurrence.until ?? '',
      calendarId: e.calendarId,
      roomId: e.roomId ?? '',
      attendees: e.attendees.map((a) => a.membershipId),
    };
  }
  const d = dayKey(start.day);
  return { title: '', description: '', location: '', allDay: false, from: `${d}T09:00`, to: `${d}T10:00`, freq: 'none' as Freq, interval: 1, until: '', calendarId: '', roomId: '', attendees: [] as string[] };
}

function FormBody({ start, calendars, members, meId, onClose, onSaved }: { start: FormStart; calendars: CalendarInfo[]; members: Member[]; meId: string; onClose: () => void; onSaved: () => void }) {
  const editing = 'event' in start ? start.event : null;
  const init = defaults(start);
  const [title, setTitle] = useState(init.title);
  const [description, setDescription] = useState(init.description);
  const [location, setLocation] = useState(init.location);
  const [allDay, setAllDay] = useState(init.allDay);
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [freq, setFreq] = useState<Freq>(init.freq);
  const [interval, setInterval] = useState(init.interval);
  const [until, setUntil] = useState(init.until);
  const [calendarId, setCalendarId] = useState(init.calendarId);
  const [roomId, setRoomId] = useState(init.roomId);
  const rooms = useData('calendar-rooms', () => listRooms(), []);
  const [attendees, setAttendees] = useState<string[]>(init.attendees);
  const [busy, setBusy] = useState(false);
  const [clashes, setClashes] = useState<string[]>([]);
  const [slots, setSlots] = useState<Block[] | null>(null);
  const writable = calendars.filter((c) => c.canEdit);

  // Tell the organiser when someone invited is already busy at the chosen time.
  const others = attendees.filter((a) => a !== meId);
  useEffect(() => {
    setClashes([]);
    if (allDay || others.length === 0 || !from || !to) return;
    const s = new Date(from);
    const e = new Date(to);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return;
    let current = true;
    const timer = setTimeout(() => {
      busyBetween(others, s.toISOString(), e.toISOString(), editing?.id)
        .then((all) => current && setClashes(all.filter((p) => p.busy.length > 0).map((p) => p.name)))
        .catch(() => undefined);
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDay, from, to, others.join(',')]);

  async function findTime() {
    const s = new Date(from);
    const e = new Date(to);
    const minutes = Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s ? 60 : Math.max(15, Math.round((e.getTime() - s.getTime()) / 60_000));
    const begin = new Date(Math.max(Date.now(), Number.isNaN(s.getTime()) ? Date.now() : s.getTime()));
    try {
      setSlots(await suggestTimes([meId, ...others], minutes, begin.toISOString(), new Date(begin.getTime() + 14 * 86_400_000).toISOString()));
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  function pick(slot: Block) {
    setFrom(toLocalInput(slot.startsAt));
    setTo(toLocalInput(slot.endsAt));
    setSlots(null);
  }

  function switchAllDay(on: boolean) {
    setAllDay(on);
    const day = from.slice(0, 10);
    setFrom(on ? day : `${day}T09:00`);
    setTo(on ? (to.slice(0, 10) || day) : `${day}T10:00`);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const startsAt = allDay ? `${from.slice(0, 10)}T00:00:00.000Z` : fromLocalInput(from);
    const endsAt = allDay ? `${to.slice(0, 10)}T00:00:00.000Z` : fromLocalInput(to);
    setBusy(true);
    try {
      const body = {
        title,
        description,
        location,
        allDay,
        startsAt,
        endsAt,
        recurrence: { freq, interval, until: freq === 'none' || !until ? null : until },
        attendeeIds: attendees.filter((a) => a !== meId),
        ...(roomId ? { roomId } : editing ? { clearRoom: true } : {}),
      };
      if (editing) await updateEvent(editing.id, body);
      else await createEvent({ ...body, calendarId: calendarId || undefined });
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const people = members.filter((m) => m.membershipId !== meId);
  return (
    <form onSubmit={submit} className="space-y-3">
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit event' : 'New event'}</DialogTitle>
        <DialogDescription>{editing && freq !== 'none' ? 'Changes apply to every occurrence.' : 'Add the details and invite people.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1">
        <Label htmlFor="ev-title">Title</Label>
        <Input id="ev-title" value={title} maxLength={200} autoFocus required onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="ev-allday" checked={allDay} onCheckedChange={(v) => switchAllDay(v === true)} />
        <Label htmlFor="ev-allday">All day</Label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="ev-from">Starts</Label>
          <Input id="ev-from" type={allDay ? 'date' : 'datetime-local'} value={from} required onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ev-to">Ends</Label>
          <Input id="ev-to" type={allDay ? 'date' : 'datetime-local'} value={to} required onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs text-muted-foreground">Invite people</legend>
        <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-border p-2">
          {people.length === 0 && <p className="text-xs text-muted-foreground">No one else to invite yet.</p>}
          {people.map((m) => (
            <div key={m.membershipId} className="flex items-center gap-2">
              <Checkbox
                id={`ev-att-${m.membershipId}`}
                checked={attendees.includes(m.membershipId)}
                onCheckedChange={(v) => setAttendees((all) => (v === true ? [...all, m.membershipId] : all.filter((a) => a !== m.membershipId)))}
              />
              <Label htmlFor={`ev-att-${m.membershipId}`}>{m.name}</Label>
            </div>
          ))}
        </div>
      </fieldset>
      {clashes.length > 0 && (
        <p role="status" className="text-xs text-destructive">
          {clashes.join(', ')} {clashes.length === 1 ? 'is' : 'are'} busy at this time.
        </p>
      )}
      {!allDay && others.length > 0 && (
        <div className="space-y-1">
          <Button type="button" variant="secondary" size="sm" onClick={() => void findTime()}>
            Find a time everyone is free
          </Button>
          {slots !== null && slots.length === 0 && <p className="text-xs text-muted-foreground">No common free time in the next two weeks.</p>}
          {slots !== null && slots.length > 0 && (
            <ul aria-label="Free times" className="flex flex-wrap gap-1">
              {slots.map((slot) => (
                <li key={slot.startsAt}>
                  <Button type="button" variant="outline" size="sm" onClick={() => pick(slot)}>
                    {new Date(slot.startsAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="ev-repeat">Repeats</Label>
          <Select value={freq} onValueChange={(v) => setFreq(v as Freq)}>
            <SelectTrigger id="ev-repeat" aria-label="Repeats">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(FREQ_LABEL) as Freq[]).map((f) => (
                <SelectItem key={f} value={f}>
                  {FREQ_LABEL[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!editing && (
          <div className="space-y-1">
            <Label htmlFor="ev-cal">Calendar</Label>
            <Select value={calendarId || 'mine'} onValueChange={(v) => setCalendarId(v === 'mine' ? '' : v)}>
              <SelectTrigger id="ev-cal" aria-label="Calendar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mine">My calendar</SelectItem>
                {writable
                  .filter((c) => c.kind !== 'personal')
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="ev-room">Room</Label>
        <Select value={roomId || 'none'} onValueChange={(v) => setRoomId(v === 'none' ? '' : v)}>
          <SelectTrigger id="ev-room" aria-label="Room">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No room</SelectItem>
            {(Array.isArray(rooms.data) ? rooms.data : []).filter((r) => r.active || r.id === roomId).map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
                {r.capacity ? ` (${r.capacity} seats)` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {freq !== 'none' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="ev-interval">Every ({UNIT[freq]})</Label>
            <Input id="ev-interval" type="number" min={1} max={52} value={interval} onChange={(e) => setInterval(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ev-until">Until (optional)</Label>
            <Input id="ev-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="ev-place">Place</Label>
        <Input id="ev-place" value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="ev-desc">Notes</Label>
        <Textarea id="ev-desc" value={description} rows={3} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !title.trim()}>
          {editing ? 'Save' : 'Create event'}
        </Button>
      </DialogFooter>
    </form>
  );
}
