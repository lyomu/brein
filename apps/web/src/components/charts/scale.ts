/*
 * Shared pieces of the chart kit: data shapes, round axis ticks, compact numbers and the colour of a
 * categorical slot. Colours come from the validated reference palette (see the `.viz` block in
 * globals.css): slots are given in fixed order, never cycled, and follow the series, not its rank.
 */

/** One position along the x axis: its key (often an ISO day), the label shown, and a value per series. */
export interface ChartRow {
  x: string;
  label: string;
  values: Record<string, number>;
}

/** A series: the key into `values`, its name, and its categorical slot (1–8). */
export interface ChartSeries {
  key: string;
  name: string;
  slot: number;
}

/** A dashed reference line: a fixed value (a limit, a target) or one value per row (an ideal line). */
export interface ChartReference {
  name: string;
  value?: number;
  values?: Record<string, number>;
}

export const seriesColor = (slot: number) => `var(--series-${Math.min(8, Math.max(1, slot))})`;

/** Round tick steps (1, 2, 2.5, 5 × a power of ten) so an axis reads 0 / 5 / 10 / 15. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Number(v.toFixed(6)));
  if (out[out.length - 1]! < max) out.push(Number((out[out.length - 1]! + step).toFixed(6)));
  return out;
}

/** In full under 10,000, compact above (12.9K). */
export function compact(v: number): string {
  if (Math.abs(v) >= 10000) return v.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 });
  return v.toLocaleString(undefined, { maximumFractionDigits: Number.isInteger(v) ? 0 : 1 });
}

/** Spreads at most `max` evenly spaced indexes over `n` positions, always keeping the first and last. */
export function labelIndexes(n: number, max: number): Set<number> {
  if (n <= max) return new Set(Array.from({ length: n }, (_, i) => i));
  const out = new Set<number>([0, n - 1]);
  const step = (n - 1) / (max - 1);
  for (let i = 1; i < max - 1; i++) out.add(Math.round(i * step));
  return out;
}
