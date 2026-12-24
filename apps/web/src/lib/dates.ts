/** "24 Dec", with the year when it isn't this one. Takes a date (2026-12-24) or a moment. */
export function shortDate(value: string | null | undefined, today = new Date()): string {
  if (!value) return '';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

/** "23 Jan – 2 Feb 2027"; one date when both ends are the same day. */
export function dateRange(from: string | null | undefined, to: string | null | undefined, today = new Date()): string {
  if (!from || !to || from === to) return shortDate(from || to, today);
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  // The year is said once, at the end, when both dates share it.
  return a.getFullYear() === b.getFullYear() ? `${shortDate(from, a)} – ${shortDate(to, today)}` : `${shortDate(from, today)} – ${shortDate(to, today)}`;
}
