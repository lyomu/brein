/*
 * Calendar: calendars, events, invitations. Plain fetch with the CSRF header (as lib/work.ts does).
 * Shapes mirror services/api/.../calendar. Times travel as ISO instants (UTC); all-day events cover
 * whole UTC dates, so they are shown by their UTC date, not shifted into the viewer's zone.
 */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { PREVIEW } from './host';
import { apiUrl } from '@/lib/company';

export type CalendarKind = 'personal' | 'team' | 'department' | 'organisation';
export type Rsvp = 'pending' | 'accepted' | 'tentative' | 'declined';
export type Freq = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type EventKind = 'event' | 'focus' | 'out_of_office';
export type MonthMode = 'day' | 'weekday' | 'last';
export type WeekDay = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';
/** For a repeating event: this occurrence, this and the following ones, or the whole series. */
export type Scope = 'this' | 'following' | 'all';
export const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080] as const;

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
  kind?: EventKind;
  title: string;
  location: string;
  /** Which occurrence this is (its original start), for changing one date of a series. */
  occursAt?: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timeZone?: string;
  recurring: boolean;
  /** This date of the series was changed on its own. */
  changed?: boolean;
  videoUrl?: string | null;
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
  count?: number | null;
  byDay?: WeekDay[] | null;
  monthMode?: MonthMode | null;
}
export interface Guest {
  id: string;
  email: string;
  name: string;
  response: Rsvp;
  answeredAt: string | null;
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
  kind?: EventKind;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timeZone?: string;
  recurrence: Recurrence;
  videoUrl?: string | null;
  reminders?: number[];
  myRemindersOff?: boolean;
  organizerId: string;
  organizerName: string;
  roomId: string | null;
  roomName: string | null;
  attendees: EventAttendee[];
  guests?: Guest[];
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
  recurrence?: { freq: Freq; interval: number; until?: string | null; count?: number | null; byDay?: WeekDay[]; monthMode?: MonthMode };
  attendeeIds?: string[];
  roomId?: string;
  clearRoom?: boolean;
  timeZone?: string;
  /** An https link; empty removes it. */
  videoUrl?: string;
  reminders?: number[];
  guests?: { email: string; name?: string }[];
  kind?: 'event' | 'focus';
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return request<T>(method, `/api/v1/calendar${path}`, body);
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const token = method === 'GET' ? undefined : await csrfToken();
  let r: Response;
  try {
    r = await fetch(apiUrl(url), {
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
const scoped = (scope?: Scope, occursAt?: string) =>
  scope ? `?scope=${scope}${occursAt ? `&occursAt=${encodeURIComponent(occursAt)}` : ''}` : '';
export const updateEvent = (id: string, input: EventInput, scope?: Scope, occursAt?: string) =>
  call<EventDetail>('PATCH', `/events/${id}${scoped(scope, occursAt)}`, input);
export const deleteEvent = (id: string, scope?: Scope, occursAt?: string) => call<void>('DELETE', `/events/${id}${scoped(scope, occursAt)}`);
/** Switches an event's reminders off (or on) for me only. */
export const setMyReminders = (id: string, off: boolean) => call<EventDetail>('PUT', `/events/${id}/reminders`, { off });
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

// ---- Focus time ------------------------------------------------------------------------------

export interface FocusBlock {
  taskId: string;
  key: string;
  title: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
}
export interface FocusProposal {
  blocks: FocusBlock[];
  unplaced: string[];
  aiUsed: boolean;
}
/** Proposes focus blocks for my open tasks in my free working hours. Nothing is written. */
export const proposeFocus = (from: string, to: string, timeZone: string, dayStartHour: number, dayEndHour: number) =>
  request<FocusProposal>('POST', '/api/v1/work/focus-plan', { from, to, timeZone, dayStartHour, dayEndHour });
export const acceptFocus = (blocks: { taskId: string; startsAt: string; endsAt: string }[]) =>
  request<EventDetail[]>('POST', '/api/v1/work/focus-plan/accept', { blocks });

// ---- Outside guests (the public answer page) -------------------------------------------------

export interface PublicInvite {
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timeZone: string;
  location: string;
  videoUrl: string | null;
  recurring: boolean;
  organizerName: string;
  workspaceName: string;
  guestName: string;
  response: Rsvp;
}
export const getInvite = (token: string) => request<PublicInvite>('GET', `/api/v1/public/events/${encodeURIComponent(token)}`);
export const answerInvite = (token: string, response: 'accepted' | 'tentative' | 'declined') =>
  request<PublicInvite>('POST', `/api/v1/public/events/${encodeURIComponent(token)}`, { response });

// ---- My time zone ----------------------------------------------------------------------------

/** Saves my time zone on my profile (an IANA name; empty means "use the browser's"). */
export const saveTimeZone = (timeZone: string) => request<void>('PATCH', '/api/v1/auth/me', { timeZone });

// ---- Words -----------------------------------------------------------------------------------

export const DAY_NAME: Record<WeekDay, string> = { MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday', SU: 'Sunday' };
export const WEEK_DAYS: WeekDay[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];

/** "Every 2 weeks on Monday and Wednesday, 10 times" — the repeat in words, for a series starting on startKey (YYYY-MM-DD). */
export function describeRepeat(r: Recurrence | undefined | null, startKey: string): string {
  if (!r || r.freq === 'none') return 'Does not repeat';
  const start = new Date(`${startKey}T12:00:00Z`);
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq];
  let text = r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`;
  if (r.freq === 'daily' && r.interval === 1) text = 'Every day';
  if (r.freq === 'weekly') {
    const days = r.byDay && r.byDay.length > 0 ? r.byDay : [WEEK_DAYS[(start.getUTCDay() + 6) % 7]!];
    const names = days.map((d) => DAY_NAME[d]);
    if (days.length === 5 && !days.includes('SA') && !days.includes('SU')) text += ' on weekdays';
    else text += ` on ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]}`;
  } else if (r.freq === 'monthly') {
    const weekday = start.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    if (r.monthMode === 'last') text += ` on the last ${weekday}`;
    else if (r.monthMode === 'weekday') text += ` on the ${ORDINAL[Math.floor((start.getUTCDate() - 1) / 7)]} ${weekday}`;
    else text += ` on day ${start.getUTCDate()}`;
  } else if (r.freq === 'yearly') {
    text += ` on ${start.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`;
  }
  if (r.count) text += `, ${r.count} times`;
  else if (r.until) text += `, until ${new Date(`${r.until}T12:00:00Z`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
  return text;
}

export function reminderLabel(minutes: number): string {
  if (minutes === 0) return 'At the start';
  if (minutes < 60) return `${minutes} minutes before`;
  if (minutes < 1440) return minutes === 60 ? '1 hour before' : `${minutes / 60} hours before`;
  if (minutes < 10080) return minutes === 1440 ? '1 day before' : `${minutes / 1440} days before`;
  return '1 week before';
}
