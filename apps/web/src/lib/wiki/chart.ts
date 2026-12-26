import type { JSONContent } from '@tiptap/core';

export type ChartPoint = { label: string; value: number };

const textOf = (node: JSONContent | undefined): string =>
  !node ? '' : node.type === 'text' ? (node.text ?? '') : (node.content ?? []).map(textOf).join(' ').replace(/\s+/g, ' ').trim();

/** A number written in a table cell: "1,200", "€3.5k", "45%", "(12)" for minus twelve. Null when it isn't one. */
export function cellNumber(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-') || s.startsWith('−');
  s = s.replace(/[()\s−-]/g, '').replace(/^[^\d.,]+/, '');
  const suffix = s.match(/[kKmMbB]$/)?.[0]?.toLowerCase();
  s = s.replace(/[^\d.,]/g, '');
  // "1.234,5" (European) or "1,234.5"
  if (/,\d{1,2}$/.test(s) && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!s || !Number.isFinite(n)) return null;
  const scaled = n * (suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : suffix === 'b' ? 1e9 : 1);
  return negative ? -scaled : scaled;
}

/** The header names and the rows' label and value, from a table block's JSON. Rows without a number are skipped. */
export function chartData(table: JSONContent, labelCol: number, valueCol: number): { columns: string[]; points: ChartPoint[] } {
  const rows = (table.content ?? []).map((r) => (r.content ?? []).map(textOf));
  const [head = [], ...body] = rows;
  const points: ChartPoint[] = [];
  for (const row of body.slice(0, 200)) {
    const value = cellNumber(row[valueCol] ?? '');
    if (value === null) continue;
    points.push({ label: row[labelCol] || `Row ${points.length + 1}`, value });
  }
  return { columns: head, points };
}
