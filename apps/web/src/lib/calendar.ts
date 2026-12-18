/*
 * Calendar: calendars, events, invitations. Plain fetch with the CSRF header (as lib/work.ts does).
 * Shapes mirror services/api/.../calendar. Times travel as ISO instants (UTC); all-day events cover
 * whole UTC dates, so they are shown by their UTC date, not shifted into the viewer's zone.
 */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { PREVIEW } from './host';

export type CalendarKind = 'personal' | 'team' | 'department' | 'organisation';
export type Rsvp = 'pending' | 'accepted' | 'tentative' | 'declined';
export type Freq = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface CalendarInfo {
  id: string;
  name: string;
  kind: CalendarKind;
  canEdit: boolean;
}
export interface CalendarEvent {
  eventId: string;
  calendarId: string;
  calendarName: string;
  calendarKind: CalendarKind;
  title: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  recurring: boolean;
  organizerId: string;
  organizerName: string;
  roomName: string | null;
  myResponse: Rsvp | null;
  attendeeCount: number;
  canEdit: boolean;
}
export interface Recurrence {
  freq: Freq;
  interval: number;
  until: string | null;
}
export interface EventAttendee {
  membershipId: string;
  name: string;
  response: Rsvp;
}
export interface EventDetail {
  id: string;
  calendarId: string;
  calendarName: string;
  calendarKind: CalendarKind;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  recurrence: Recurrence;
  organizerId: string;
  organizerName: string;
  roomId: string | null;
  roomName: string | null;
  attendees: EventAttendee[];
  myResponse: Rsvp | null;
  canEdit: boolean;
}
export interface EventInput {
  calendarId?: string;
  title?: string;
  description?: string;
  location?: string;
  startsAt?: string;
  endsAt?: string;
  allDay?: boolean;
  recurrence?: { freq: Freq; interval: number; until?: string | null };
  attendeeIds?: string[];
  roomId?: string;
  clearRoom?: boolean;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = method === 'GET' ? undefined : await csrfToken();
  let r: Response;
  try {
    r = await fetch(`/api/v1/calendar${path}`, {
      method,
      credentials: 'same-origin',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { 'x-xsrf-token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!r.ok) {
    const problem = (await r.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(r.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
  }
  return (r.status === 204 ? undefined : await r.json()) as T;
}

const preview = <T>(v: T, real: () => Promise<T>) => (PREVIEW ? Promise.resolve(v) : real());

export const listCalendars = () => preview<CalendarInfo[]>([], () => call('GET', '/calendars'));
export const eventsBetween = (from: Date, to: Date) =>
  preview<CalendarEvent[]>([], () => call('GET', `/events?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`));
export const getEvent = (id: string) => call<EventDetail>('GET', `/events/${id}`);
export const createEvent = (input: EventInput) => call<EventDetail>('POST', '/events', input);
export const updateEvent = (id: string, input: EventInput) => call<EventDetail>('PATCH', `/events/${id}`, input);
export const deleteEvent = (id: string) => call<void>('DELETE', `/events/${id}`);
export const skipOccurrence = (id: string, occursAt: string) => call<void>('POST', `/events/${id}/skip`, { occursAt });
export const respondToEvent = (id: string, response: 'accepted' | 'tentative' | 'declined') =>
  call<EventDetail>('PUT', `/events/${id}/response`, { response });

// ---- Dates ---------------------------------------------------------------------------------

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);
/** Monday of the week containing d, at local midnight. */
export const startOfWeek = (d: Date) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

/** The 6 weeks (42 days) a month view shows, starting on a Monday. */
export function monthGrid(d: Date): Date[] {
  const first = startOfWeek(startOfMonth(d));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

const utcKey = (iso: string) => iso.slice(0, 10);

/** The local days an occurrence touches. All-day events use their UTC dates; the end is exclusive. */
export function daysOf(e: Pick<CalendarEvent, 'startsAt' | 'endsAt' | 'allDay'>): string[] {
  const keys: string[] = [];
  if (e.allDay) {
    let day = new Date(`${utcKey(e.startsAt)}T12:00:00`);
    const last = utcKey(e.endsAt);
    for (let i = 0; i < 62; i++) {
      const k = dayKey(day);
      if (k >= last) break;
      keys.push(k);
      day = addDays(day, 1);
    }
    return keys.length ? keys : [utcKey(e.startsAt)];
  }
  const start = new Date(e.startsAt);
  const end = new Date(e.endsAt);
  let day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let i = 0; i < 62; i++) {
    keys.push(dayKey(day));
    day = addDays(day, 1);
    if (day.getTime() >= end.getTime()) break;
  }
  return keys;
}

export const timeLabel = (e: Pick<CalendarEvent, 'startsAt' | 'allDay'>) =>
  e.allDay ? 'All day' : new Date(e.startsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Value for an <input type="datetime-local"> from an ISO instant, in the viewer's zone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export const fromLocalInput = (value: string) => new Date(value).toISOString();

export const KIND_LABEL: Record<CalendarKind, string> = { personal: 'Personal', team: 'Team', department: 'Department', organisation: 'Company' };
export const RESPONSE_LABEL: Record<Rsvp, string> = { pending: 'No answer yet', accepted: 'Going', tentative: 'Maybe', declined: 'Not going' };

// ---- Availability ----------------------------------------------------------------------------

export interface Block {
  startsAt: string;
  endsAt: string;
}
export interface PersonBusy {
  membershipId: string;
  name: string;
  busy: Block[];
}
/** When people are busy in a range (time only, never titles). */
export const busyBetween = (membershipIds: string[], from: string, to: string, ignoreEventId?: string) =>
  call<PersonBusy[]>('POST', '/availability', { membershipIds, from, to, ignoreEventId });
/** The first times everyone is free, on weekdays between 9:00 and 17:00 in the asker's zone. */
export const suggestTimes = (membershipIds: string[], durationMinutes: number, from: string, to: string) =>
  call<Block[]>('POST', '/suggestions', {
    membershipIds,
    durationMinutes,
    from,
    to,
    dayStartHour: 9,
    dayEndHour: 17,
    offsetMinutes: -new Date().getTimezoneOffset(),
  });

// ---- Rooms -----------------------------------------------------------------------------------

export interface Room {
  id: string;
  name: string;
  capacity: number | null;
  active: boolean;
}
export interface Booking {
  roomId: string;
  eventId: string;
  startsAt: string;
  endsAt: string;
  bookedBy: string;
}
export const listRooms = () => preview<Room[]>([], () => call('GET', '/rooms'));
export const createRoom = (name: string, capacity?: number) => call<Room>('POST', '/rooms', { name, capacity });
export const updateRoom = (id: string, patch: Record<string, unknown>) => call<Room>('PATCH', `/rooms/${id}`, patch);
export const bookingsBetween = (from: Date, to: Date) =>
  preview<Booking[]>([], () => call('GET', `/bookings?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`));
