/** Whole cents as money. */
export const money = (cents: number) => (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD' });

/** Whole cents as money in a given currency (ISO code); falls back to the bare number for a code the browser doesn't know. */
export function moneyIn(cents: number, currency: string | null | undefined = 'USD'): string {
  try {
    return (cents / 100).toLocaleString(undefined, { style: 'currency', currency: currency || 'USD' });
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency ?? ''}`.trim();
  }
}

/** A tax rate in basis points (2000) as a percentage to edit ("20"), and back. */
export const percentFromBp = (bp: number | null | undefined) => (bp ? String(bp / 100) : '');
export function toBp(text: string | undefined): number | null {
  const n = Number(text);
  return !text?.trim() || !Number.isFinite(n) || n < 0 || n > 100 ? null : Math.round(n * 100);
}

/** What someone typed ("12.5") as whole cents; null when it is empty or not a number. */
export function toCents(text: string | undefined): number | null {
  const n = Number(text);
  return !text?.trim() || !Number.isFinite(n) ? null : Math.round(n * 100);
}

/** Whole cents as an amount to edit. */
export const fromCents = (cents: number | null | undefined) => (cents === null || cents === undefined ? '' : (cents / 100).toFixed(2));

/** Tax on a net amount at a rate in basis points, rounded half up to the cent as the server does. */
export const taxOn = (netCents: number, rateBp: number) => Math.round((netCents * rateBp) / 10000);
