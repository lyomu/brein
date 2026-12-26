/* How full a day is, and where it has room: worked out from the events already on screen. */
import type { CalendarEvent } from './calendar';
import { segments } from './calendar-time';

export type Span = { from: number; to: number };

/** Events that take your time: timed, shorter than a day, not away or focus time, and not declined. */
const takesTime = (e: CalendarEvent) =>
  !e.allDay &&
  Date.parse(e.endsAt) - Date.parse(e.startsAt) < 86_400_000 &&
  e.kind !== 'out_of_office' &&
  e.kind !== 'focus' &&
  e.myResponse !== 'declined';

/** The minutes of one day (in `zone`) taken by events, overlaps merged, in order. */
export function busySpans(events: CalendarEvent[], key: string, zone: string): Span[] {
  const spans = events
    .filter(takesTime)
    .flatMap((e) => segments(e.startsAt, e.endsAt, zone).filter((s) => s.key === key).map((s) => ({ from: s.from, to: s.to })))
    .sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

const clip = (s: Span, from: number, to: number): Span | null => {
  const a = Math.max(s.from, from);
  const b = Math.min(s.to, to);
  return b > a ? { from: a, to: b } : null;
};

/** Booked minutes within working hours, against the working day's length. */
export function dayLoad(events: CalendarEvent[], key: string, zone: string, dayStart: number, dayEnd: number): { booked: number; capacity: number } {
  const from = dayStart * 60;
  const to = dayEnd * 60;
  const booked = busySpans(events, key, zone).reduce((n, s) => n + ((c) => (c ? c.to - c.from : 0))(clip(s, from, to)), 0);
  return { booked, capacity: Math.max(0, to - from) };
}

/**
 * Stretches of working hours with nothing booked, at least `min` minutes long. `after` (minutes into the day)
 * leaves out time already gone, for "free time left today".
 */
export function freeGaps(events: CalendarEvent[], key: string, zone: string, dayStart: number, dayEnd: number, min = 30, after = 0): Span[] {
  let cursor = Math.max(dayStart * 60, after);
  const end = dayEnd * 60;
  const out: Span[] = [];
  for (const s of busySpans(events, key, zone)) {
    if (s.to <= cursor) continue;
    if (s.from >= end) break;
    if (s.from - cursor >= min) out.push({ from: cursor, to: Math.min(s.from, end) });
    cursor = Math.max(cursor, s.to);
  }
  if (end - cursor >= min) out.push({ from: cursor, to: end });
  return out;
}

/** "45m", "2h", "1h 30m". */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** The ISO week number of a date key (weeks start on Monday; week 1 holds the first Thursday). */
export function isoWeek(key: string): number {
  const d = new Date(`${key}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil((Math.floor((d.getTime() - yearStart) / 86_400_000) + 1) / 7);
}
