/*
 * Calendar time in a chosen zone. The grid shows the viewer's own zone (their profile setting, else the
 * browser's); days are wall dates written YYYY-MM-DD; a time of day is minutes since that day's midnight.
 * All-day events cover whole UTC dates (see lib/calendar.ts), so they are placed by their UTC date.
 */

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(zone, f);
  }
  return f;
}

export function validZone(zone: string): boolean {
  try {
    format(zone);
    return true;
  } catch {
    return false;
  }
}

/** The wall date and time of an instant in a zone. */
export function wall(at: Date | string | number, zone: string): { key: string; minutes: number } {
  const d = at instanceof Date ? at : new Date(at);
  const p: Record<string, string> = {};
  for (const part of format(zone).formatToParts(d)) p[part.type] = part.value;
  const hour = Number(p.hour) % 24;
  return { key: `${p.year}-${p.month}-${p.day}`, minutes: hour * 60 + Number(p.minute) };
}

/** How far the zone is ahead of UTC at an instant, in minutes. */
function offsetAt(ms: number, zone: string): number {
  const p: Record<string, string> = {};
  for (const part of format(zone).formatToParts(new Date(ms))) p[part.type] = part.value;
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** The instant of a wall date and time in a zone. A time skipped by a clock change moves forward. */
export function instantOf(key: string, minutes: number, zone: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - offsetAt(guess, zone) * 60_000;
  t = guess - offsetAt(t, zone) * 60_000;
  return new Date(t);
}

export const keyAdd = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** 0 Sunday … 6 Saturday. */
export const keyWeekday = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay();
export const keyDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
export const weekStartKey = (key: string, weekStart: 0 | 1) => keyAdd(key, -((keyWeekday(key) - weekStart + 7) % 7));
/** The 42 days a month view shows. */
export function monthKeys(key: string, weekStart: 0 | 1): string[] {
  const first = weekStartKey(`${key.slice(0, 8)}01`, weekStart);
  return Array.from({ length: 42 }, (_, i) => keyAdd(first, i));
}
export const todayKey = (zone: string) => wall(new Date(), zone).key;

/** A wall date written for people, e.g. "Thursday, 10 March". */
export const dayLabel = (key: string, options: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00Z`).toLocaleDateString([], { ...options, timeZone: 'UTC' });
export const timeIn = (at: Date | string, zone: string) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: zone });
export const hourLabel = (hour: number) => new Date(Date.UTC(2026, 0, 1, hour)).toLocaleTimeString([], { hour: 'numeric', timeZone: 'UTC' });
export const minutesLabel = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
/** "GMT+3" style name of a zone now. */
export function zoneShort(zone: string): string {
  try {
    return new Intl.DateTimeFormat([], { timeZone: zone, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? zone;
  } catch {
    return zone;
  }
}
export function allZones(): string[] {
  const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone');
  return list && list.length > 0 ? list : ['UTC', 'Europe/London', 'Europe/Berlin', 'Africa/Lagos', 'Africa/Nairobi', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Tokyo'];
}

export const snap = (minutes: number, step = 15) => Math.round(minutes / step) * step;

/** All-day events: the UTC dates they cover, end exclusive. */
export function allDayKeys(startsAt: string, endsAt: string): string[] {
  const first = startsAt.slice(0, 10);
  const last = endsAt.slice(0, 10);
  const out: string[] = [];
  for (let k = first; k < last && out.length < 62; k = keyAdd(k, 1)) out.push(k);
  return out.length ? out : [first];
}

/** The days an event touches in a zone, with the minutes it covers on each. */
export function segments(startsAt: string, endsAt: string, zone: string): { key: string; from: number; to: number }[] {
  const s = wall(startsAt, zone);
  const e = wall(endsAt, zone);
  const out: { key: string; from: number; to: number }[] = [];
  let key = s.key;
  for (let i = 0; i < 62; i++) {
    const last = key === e.key;
    const from = key === s.key ? s.minutes : 0;
    const to = last ? e.minutes : 1440;
    if (to > from || (last && key === s.key)) out.push({ key, from, to: Math.max(to, from + 15) });
    if (last || keyDiff(e.key, key) <= 0) break;
    key = keyAdd(key, 1);
    if (key === e.key && e.minutes === 0) break;
  }
  return out;
}

/**
 * Side-by-side columns for overlapping blocks of one day: each gets its column and how many columns its
 * cluster needs, so overlapping events share the width as in Google Calendar and Outlook.
 */
export function layoutColumns<T extends { from: number; to: number }>(items: T[]): (T & { col: number; cols: number })[] {
  const sorted = [...items].sort((a, b) => a.from - b.from || b.to - a.to);
  const out: (T & { col: number; cols: number })[] = [];
  let cluster: (T & { col: number; cols: number })[] = [];
  let clusterEnd = -1;
  const close = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) c.cols = cols;
    out.push(...cluster);
    cluster = [];
  };
  for (const item of sorted) {
    if (cluster.length && item.from >= clusterEnd) close();
    const taken = new Set(cluster.filter((c) => c.to > item.from).map((c) => c.col));
    let col = 0;
    while (taken.has(col)) col++;
    cluster.push({ ...item, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, item.to);
  }
  if (cluster.length) close();
  return out;
}
