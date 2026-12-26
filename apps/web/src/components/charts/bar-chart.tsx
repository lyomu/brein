'use client';

import { useState } from 'react';

import { Legend, ReferenceKey } from './chart-card';
import { compact, labelIndexes, seriesColor, ticks, type ChartReference, type ChartRow, type ChartSeries } from './scale';
import { useWidth } from './use-width';

/** A bar with a 4px rounded data end and a square end on the baseline. */
function barPath(x: number, y: number, w: number, h: number, horizontal: boolean, round: boolean) {
  const r = round ? Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h) : 0;
  if (h <= 0 || w <= 0) return '';
  if (horizontal) return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

interface Props {
  rows: ChartRow[];
  series: ChartSeries[];
  summary: string;
  /** Stack the series in one bar per row; otherwise they stand side by side. */
  stacked?: boolean;
  /** Bars run left to right with the row labels on the left (for long names: projects, categories). */
  horizontal?: boolean;
  reference?: ChartReference;
  height?: number;
  onSelect?: (row: ChartRow) => void;
  unit?: string;
  /** Print the total at each bar's end (fine for a handful of bars, never for many). */
  endLabels?: boolean;
}

/**
 * Columns or bars, grouped or stacked. Bars are at most 24px thick with a 2px card-coloured gap between
 * touching segments; each bar is its own hover and focus target, and the hovered one lifts slightly.
 */
export function BarChart({ rows, series, summary, stacked, horizontal, reference, height, onSelect, unit, endLabels }: Props) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; s: number } | null>(null);
  const w = Math.max(240, width);
  const n = rows.length;
  const pad = horizontal ? { l: Math.min(160, Math.max(60, ...rows.map((r) => r.label.length * 6.2 + 8))), r: endLabels ? 40 : 12, t: 4, b: 20 } : { l: 36, r: 12, t: endLabels ? 16 : 10, b: 22 };
  const band = horizontal ? 30 : 0;
  const h = horizontal ? pad.t + pad.b + Math.max(1, n) * band : height ?? 200;
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  const totals = rows.map((r) => series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0));
  const dataMax = stacked ? Math.max(0, ...totals) : Math.max(0, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0)));
  const tk = ticks(Math.max(dataMax, reference?.value ?? 0));
  const max = tk[tk.length - 1] || 1;
  const slot = (horizontal ? plotH : plotW) / Math.max(1, n);
  const groups = stacked ? 1 : series.length;
  const thick = Math.min(24, Math.max(3, (slot * 0.7 - (groups - 1) * 2) / groups));
  const len = (v: number) => (v / max) * (horizontal ? plotW : plotH);
  const shownLabels = labelIndexes(n, horizontal ? n : Math.max(2, Math.floor(plotW / 56)));

  const bars = rows.flatMap((r, i) => {
    let acc = 0;
    const start = (horizontal ? pad.t : pad.l) + i * slot + (slot - (thick * groups + (groups - 1) * 2)) / 2;
    return series.map((s, si) => {
      const v = r.values[s.key] ?? 0;
      const off = stacked ? 0 : si * (thick + 2);
      const from = acc;
      if (stacked) acc += v;
      const gap = stacked && from > 0 ? 2 : 0;
      const l = Math.max(0, len(v) - gap);
      const last = !stacked || series.slice(si + 1).every((t) => (r.values[t.key] ?? 0) === 0);
      const d = horizontal
        ? barPath(pad.l + len(from) + gap, start + off, l, thick, true, last)
        : barPath(start + off, pad.t + plotH - len(from) - gap - l, thick, l, false, last);
      return { i, si, d, v };
    });
  });
  const tip = hover ? { row: rows[hover.i]!, s: series[hover.s]! } : null;
  const tipPos = hover
    ? horizontal
      ? { left: pad.l + len(stacked ? totals[hover.i]! : rows[hover.i]!.values[series[hover.s]!.key] ?? 0) + 8, top: pad.t + hover.i * slot }
      : { left: Math.min(w - 150, pad.l + hover.i * slot + slot / 2 + 8), top: 0 }
    : null;

  return (
    <figure className="space-y-2">
      <div ref={box} className="relative">
        <svg width={w} height={h} className="block max-w-full" role="img" aria-label={summary} onMouseLeave={() => setHover(null)}>
          {tk.map((t) => {
            const p = horizontal ? pad.l + len(t) : pad.t + plotH - len(t);
            return (
              <g key={t}>
                {horizontal ? <line x1={p} x2={p} y1={pad.t} y2={pad.t + plotH} stroke="var(--color-border)" /> : <line x1={pad.l} x2={w - pad.r} y1={p} y2={p} stroke="var(--color-border)" />}
                <text x={horizontal ? p : pad.l - 6} y={horizontal ? h - 6 : p + 3.5} textAnchor={horizontal ? 'middle' : 'end'} className="fill-muted-foreground text-[11px] tabular-nums">{compact(t)}</text>
              </g>
            );
          })}
          {rows.map((r, i) =>
            shownLabels.has(i) ? (
              horizontal ? (
                <text key={r.x} x={pad.l - 8} y={pad.t + i * slot + slot / 2 + 4} textAnchor="end" className="fill-foreground text-[11px]">{r.label.length > 26 ? `${r.label.slice(0, 25)}…` : r.label}</text>
              ) : (
                <text key={r.x} x={pad.l + i * slot + slot / 2} y={h - 6} textAnchor="middle" className="fill-muted-foreground text-[11px]">{r.label}</text>
              )
            ) : null,
          )}
          {/* A wide transparent target per row, so thin bars are easy to reach with a pointer. */}
          {rows.map((r, i) => (
            <rect
              key={`hit-${r.x}`}
              aria-hidden
              x={horizontal ? pad.l : pad.l + i * slot}
              y={horizontal ? pad.t + i * slot : pad.t}
              width={horizontal ? plotW : slot}
              height={horizontal ? slot : plotH}
              fill="transparent"
              onMouseEnter={() => setHover({ i, s: 0 })}
              onClick={() => onSelect?.(r)}
              style={{ cursor: onSelect ? 'pointer' : undefined }}
            />
          ))}
          {bars.map((b) =>
            b.d ? (
              <path
                key={`${b.i}-${b.si}`}
                d={b.d}
                fill={seriesColor(series[b.si]!.slot)}
                fillOpacity={hover && (hover.i !== b.i || hover.s !== b.si) ? 0.7 : 1}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${rows[b.i]!.label}, ${series[b.si]!.name}: ${compact(b.v)}${unit ? ` ${unit}` : ''}`}
                className="outline-none focus-visible:stroke-[var(--color-ring)] focus-visible:stroke-2"
                style={{ cursor: onSelect ? 'pointer' : undefined }}
                onMouseEnter={() => setHover({ i: b.i, s: b.si })}
                onFocus={() => setHover({ i: b.i, s: b.si })}
                onBlur={() => setHover(null)}
                onClick={() => onSelect?.(rows[b.i]!)}
                onKeyDown={(e) => e.key === 'Enter' && onSelect?.(rows[b.i]!)}
              />
            ) : null,
          )}
          {reference?.value !== undefined && (
            <g pointerEvents="none">
              {horizontal ? (
                <line x1={pad.l + len(reference.value)} x2={pad.l + len(reference.value)} y1={pad.t} y2={pad.t + plotH} stroke="var(--color-muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />
              ) : (
                <line x1={pad.l} x2={w - pad.r} y1={pad.t + plotH - len(reference.value)} y2={pad.t + plotH - len(reference.value)} stroke="var(--color-muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />
              )}
            </g>
          )}
          {endLabels &&
            rows.map((r, i) => {
              const t = stacked ? totals[i]! : Math.max(...series.map((s) => r.values[s.key] ?? 0));
              return horizontal ? (
                <text key={`e-${r.x}`} x={pad.l + len(t) + 6} y={pad.t + i * slot + slot / 2 + 4} className="fill-foreground text-[11px] tabular-nums">{compact(t)}</text>
              ) : (
                <text key={`e-${r.x}`} x={pad.l + i * slot + slot / 2} y={pad.t + plotH - len(t) - 4} textAnchor="middle" className="fill-foreground text-[11px] tabular-nums">{compact(t)}</text>
              );
            })}
          <line x1={pad.l} x2={horizontal ? pad.l : w - pad.r} y1={horizontal ? pad.t : pad.t + plotH} y2={pad.t + plotH} stroke="var(--color-muted-foreground)" strokeOpacity={0.5} />
        </svg>
        {tip && tipPos && (
          <div role="tooltip" className="pointer-events-none absolute z-10 min-w-28 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md" style={tipPos}>
            <p className="mb-1 text-muted-foreground">{tip.row.label}</p>
            {(stacked || series.length > 1 ? [...series].reverse() : [tip.s]).map((s) => (
              <p key={s.key} className="flex items-center gap-2">
                <span aria-hidden className="size-2 rounded-sm" style={{ background: seriesColor(s.slot) }} />
                <strong className="tabular-nums">{compact(tip.row.values[s.key] ?? 0)}{unit ? ` ${unit}` : ''}</strong>
                <span className="text-muted-foreground">{s.name}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <Legend series={series} extra={reference ? <ReferenceKey name={`${reference.name}${reference.value !== undefined ? ` (${compact(reference.value)})` : ''}`} /> : undefined} />
    </figure>
  );
}

/** A histogram is columns over ordered buckets (under a day, 1–3 days, …): one series, no gaps between meaning. */
export function Histogram({ buckets, name, summary, unit, onSelect }: { buckets: { key: string; label: string; count: number }[]; name: string; summary: string; unit?: string; onSelect?: (key: string) => void }) {
  return (
    <BarChart
      rows={buckets.map((b) => ({ x: b.key, label: b.label, values: { count: b.count } }))}
      series={[{ key: 'count', name, slot: 1 }]}
      summary={summary}
      unit={unit}
      endLabels={buckets.length <= 8}
      onSelect={onSelect ? (r) => onSelect(r.x) : undefined}
    />
  );
}
