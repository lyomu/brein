'use client';

import { useState, type ReactNode } from 'react';
import { cn } from '@company-brain/design-system';

import { compact, seriesColor, type ChartRow, type ChartSeries } from './scale';

/** The legend: a swatch that mirrors the mark (a line for lines, a block for bars and areas), then the name. */
export function Legend({ series, mark = 'block', extra }: { series: ChartSeries[]; mark?: 'line' | 'block'; extra?: ReactNode }) {
  if (series.length < 2 && !extra) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.length > 1 &&
        series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('inline-block', mark === 'line' ? 'h-0.5 w-3 rounded-full' : 'size-2.5 rounded-sm')} style={{ background: seriesColor(s.slot) }} />
            {s.name}
          </li>
        ))}
      {extra}
    </ul>
  );
}

/** A legend entry for a dashed reference line. */
export function ReferenceKey({ name }: { name: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg aria-hidden width="14" height="4"><line x1="0" x2="14" y1="2" y2="2" stroke="var(--color-muted-foreground)" strokeWidth="1.5" strokeDasharray="4 3" /></svg>
      {name}
    </li>
  );
}

/** The same numbers as the chart, as a table: always reachable without hovering. */
export function ChartTable({ rows, series, xName = 'Date', extra }: { rows: ChartRow[]; series: ChartSeries[]; xName?: string; extra?: { name: string; values: Record<string, number> } }) {
  return (
    <div className="max-h-72 overflow-auto rounded-md border border-border">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-card">
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="px-2 py-1.5 font-medium">{xName}</th>
            {series.map((s) => <th key={s.key} className="px-2 py-1.5 text-right font-medium">{s.name}</th>)}
            {extra && <th className="px-2 py-1.5 text-right font-medium">{extra.name}</th>}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.x} className="border-b border-border last:border-0">
              <td className="px-2 py-1">{r.label}</td>
              {series.map((s) => <td key={s.key} className="px-2 py-1 text-right">{compact(r.values[s.key] ?? 0)}</td>)}
              {extra && <td className="px-2 py-1 text-right">{extra.values[r.x] === undefined ? '—' : compact(extra.values[r.x]!)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A chart in a card: a title, one line saying what it shows, the chart (or its table), and a "Show as a
 * table" switch. While new numbers load the last drawing stays, dimmed, so nothing jumps.
 */
export function ChartCard({
  title,
  description,
  table,
  children,
  empty,
  loading,
  className,
  action,
}: {
  title: string;
  description?: string;
  /** The table view; leave it out only when the chart already prints every value. */
  table?: ReactNode;
  children: ReactNode;
  /** When set, shown instead of the chart: why there is nothing to draw yet. */
  empty?: string | null;
  loading?: boolean;
  className?: string;
  action?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn('viz flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4', className)} aria-label={title}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {table && !empty && (
            <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setAsTable((v) => !v)}>
              {asTable ? 'Show chart' : 'Show as a table'}
            </button>
          )}
        </div>
      </header>
      <div className={cn('min-w-0 transition-opacity', loading && 'opacity-50')}>
        {empty ? <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p> : asTable && table ? table : children}
      </div>
    </section>
  );
}
