/**
 * The workspace's currency (set in Workspace settings, ADR 0049). The shell loads it once and remembers it per workspace,
 * so amounts that don't name their own currency show in it from the first paint. AI costs are the exception: model
 * providers bill in US dollars, so those stay in USD (see lib/memory).
 */
let workspaceCurrency = 'USD';
const KEY = 'cb.currency';

export function setWorkspaceCurrency(code: string | null | undefined) {
  if (!code || !/^[A-Z]{3}$/.test(code)) return;
  workspaceCurrency = code;
  try {
    window.localStorage.setItem(KEY, code);
  } catch {
    // private mode: it is loaded again next time
  }
}

/** The remembered currency, before the settings arrive. */
export function rememberedCurrency(): string {
  try {
    const c = typeof window === 'undefined' ? null : window.localStorage.getItem(KEY);
    if (c && /^[A-Z]{3}$/.test(c)) workspaceCurrency = c;
  } catch {
    // ignore
  }
  return workspaceCurrency;
}

if (typeof window !== 'undefined') rememberedCurrency();

export const currentCurrency = () => workspaceCurrency;

/** Whole cents as money in the workspace currency. */
export const money = (cents: number) => moneyIn(cents, workspaceCurrency);

/** Whole cents as money in a given currency (ISO code), the workspace's when none is given; the bare number for a code the browser doesn't know. */
export function moneyIn(cents: number, currency?: string | null): string {
  const code = currency || workspaceCurrency;
  try {
    return (cents / 100).toLocaleString(undefined, { style: 'currency', currency: code });
  } catch {
    return `${(cents / 100).toFixed(2)} ${code}`.trim();
  }
}

/** An exchange rate, readable: six significant figures, no trailing zeros ("0.651657", "129.5"). */
export const rate = (r: number) => Number(r.toPrecision(6)).toLocaleString(undefined, { maximumFractionDigits: 6 });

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
