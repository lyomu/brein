/** Time zones for pickers: every IANA zone the browser knows, with its offset now and a readable city. */

export interface TimeZoneOption {
  value: string;
  label: string;
  hint: string;
  group: string;
  keywords: string[];
}

/** "UTC+03:00" for a zone at a moment. */
export function utcOffset(zone: string, at = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value;
    if (!part || part === 'GMT') return 'UTC+00:00';
    return part.replace('GMT', 'UTC');
  } catch {
    return '';
  }
}

/** Minutes east of UTC, for sorting. */
function offsetMinutes(offset: string): number {
  const m = /UTC([+-])(\d{2}):(\d{2})/.exec(offset);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** "Africa/Dar_es_Salaam" → "Dar es Salaam"; "America/Argentina/Buenos_Aires" → "Buenos Aires, Argentina". */
export function cityOf(zone: string): string {
  const parts = zone.split('/').map((p) => p.replaceAll('_', ' '));
  if (parts.length <= 1) return parts[0] ?? zone;
  const city = parts[parts.length - 1]!;
  return parts.length > 2 ? `${city}, ${parts.slice(1, -1).join(', ')}` : city;
}

/** The zone's long name now, e.g. "East Africa Time", when the browser knows one. */
function longName(zone: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'long' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function allZones(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone');
  const zones = supported && supported.length > 0 ? supported : ['UTC'];
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}

let cache: { day: string; options: TimeZoneOption[] } | null = null;

/** Every zone, grouped by region and sorted by offset, with the browser's own zone first under "Suggested". */
export function timeZoneOptions(at = new Date()): TimeZoneOption[] {
  const day = at.toISOString().slice(0, 10);
  if (cache && cache.day === day) return cache.options;
  const mine = browserTimeZone();
  const build = (zone: string, group: string): TimeZoneOption => {
    const hint = utcOffset(zone, at);
    const name = longName(zone, at);
    return { value: zone, label: zone === 'UTC' ? 'UTC' : cityOf(zone), hint, group, keywords: [zone, hint, name, zone.split('/')[0] ?? ''] };
  };
  const rest = allZones()
    .filter((z) => z !== mine)
    .map((z) => build(z, z === 'UTC' ? 'Universal' : (z.split('/')[0] ?? 'Other').replaceAll('_', ' ')))
    .sort((a, b) => a.group.localeCompare(b.group) || offsetMinutes(a.hint) - offsetMinutes(b.hint) || a.label.localeCompare(b.label));
  const options = [build(mine, 'Suggested'), ...rest];
  cache = { day, options };
  return options;
}

/** Whether a string is a zone the browser accepts. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
