/** Whole cents as money. */
export const money = (cents: number) => (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD' });

/** What someone typed ("12.5") as whole cents; null when it is empty or not a number. */
export function toCents(text: string | undefined): number | null {
  const n = Number(text);
  return !text?.trim() || !Number.isFinite(n) ? null : Math.round(n * 100);
}

/** Whole cents as an amount to edit. */
export const fromCents = (cents: number | null | undefined) => (cents === null || cents === undefined ? '' : (cents / 100).toFixed(2));
