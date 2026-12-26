'use client';

import { useState, type KeyboardEvent } from 'react';

import { Legend, ReferenceKey } from './chart-card';
import { compact, labelIndexes, seriesColor, ticks, type ChartReference, type ChartRow, type ChartSeries } from './scale';
import { useWidth } from './use-width';

interface Props {
  rows: ChartRow[];
  series: ChartSeries[];
  /** What the chart says in one sentence, for screen readers. */
  summary: string;
  reference?: ChartReference;
  /** A dashed vertical marker at one x (today, a target date). */
  marker?: { x: string; name: string };
  height?: number;
  /** Stack the series as areas (cumulative flow) instead of drawing lines. */
  stacked?: boolean;
  /** Called when a position is clicked or chosen with Enter: open the list behind it. */
  onSelect?: (row: ChartRow) => void;
  unit?: string;
}

const PAD = { l: 36, r: 12, t: 10, b: 22 };

/**
 * Lines (or stacked areas) over time. A crosshair snaps to the nearest position and one tooltip lists every
 * series there; arrow keys move it when the chart has focus. 2px lines, a light wash under a single line,
 * recessive hairline grid, dashed reference line in the secondary ink with its name at the end.
 */
export function LineChart({ rows, series, summary, reference, marker, height = 200, stacked, onSelect, unit }: Props) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const w = Math.max(240, width);
  const h = height;
  const n = rows.length;
  const plotW = w - PAD.l - PAD.r;
  const plotH = h - PAD.t - PAD.b;

  const totals = rows.map((r) => series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0));
  const refVals = reference?.values ? rows.map((r) => reference.values![r.x] ?? 0) : reference?.value !== undefined ? [reference.value] : [];
  const dataMax = stacked ? Math.max(0, ...totals) : Math.max(0, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0)));
  const tk = ticks(Math.max(dataMax, ...refVals));
  const max = tk[tk.length - 1] || 1;
  const x = (i: number) => PAD.l + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.t + plotH - (v / max) * plotH;
  const shownLabels = labelIndexes(n, Math.max(2, Math.floor(plotW / 70)));

  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  /** A line through the positions that have a value; a missing value (a future day) leaves a gap. */
  const gappy = (vals: (number | undefined)[]) => {
    let pen = false;
    return vals.map((v, i) => {
      if (v === undefined) {
        pen = false;
        return '';
      }
      const cmd = pen ? 'L' : 'M';
      pen = true;
      return `${cmd}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    }).join(' ');
  };
  // Stacked: each band runs from the running total below it to the total including it.
  const bands = stacked
    ? series.map((s, si) => {
        const below = rows.map((r) => series.slice(0, si).reduce((a, b) => a + (r.values[b.key] ?? 0), 0));
        const top = rows.map((r, i) => below[i]! + (r.values[s.key] ?? 0));
        const d = `${line(top)} ${below.map((v, i) => `L${x(n - 1 - i).toFixed(1)},${y(below[n - 1 - i]!).toFixed(1)}`).join(' ')} Z`;
        return { s, d, top };
      })
    : [];
  const markerI = marker ? rows.findIndex((r) => r.x === marker.x) : -1;

  const move = (e: KeyboardEvent) => {
    if (!n) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((v) => Math.max(0, Math.min(n - 1, (v ?? (e.key === 'ArrowRight' ? -1 : n)) + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Enter' && hover !== null && onSelect) onSelect(rows[hover]!);
    else if (e.key === 'Escape') setHover(null);
  };
  const shown = hover === null ? null : rows[hover]!;

  return (
    <figure className="space-y-2">
      <div ref={box} className="relative">
        <svg
          width={w}
          height={h}
          className="block max-w-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          role="img"
          aria-label={summary}
          tabIndex={0}
          onKeyDown={move}
          onBlur={() => setHover(null)}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - r.left;
            setHover(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - PAD.l) / plotW) * (n - 1)))));
          }}
          onClick={() => hover !== null && onSelect?.(rows[hover]!)}
          style={{ cursor: onSelect ? 'pointer' : undefined }}
        >
          {tk.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--color-border)" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">{compact(t)}</text>
            </g>
          ))}
          {rows.map((r, i) =>
            shownLabels.has(i) ? (
              <text key={r.x} x={x(i)} y={h - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="fill-muted-foreground text-[11px]">{r.label}</text>
            ) : null,
          )}
          {bands.map(({ s, d }) => <path key={s.key} d={d} fill={seriesColor(s.slot)} fillOpacity={0.85} stroke="var(--color-card)" strokeWidth={1.5} strokeLinejoin="round" />)}
          {markerI >= 0 && (
            <g>
              <line x1={x(markerI)} x2={x(markerI)} y1={PAD.t} y2={PAD.t + plotH} stroke="var(--color-muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={x(markerI) + 4} y={PAD.t + 10} className="fill-muted-foreground text-[11px]">{marker!.name}</text>
            </g>
          )}
          {reference && refVals.length > 0 && (
            <path
              d={reference.values ? line(refVals) : `M${PAD.l},${y(reference.value!)} L${w - PAD.r},${y(reference.value!)}`}
              fill="none"
              stroke="var(--color-muted-foreground)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
          )}
          {!stacked &&
            series.map((s) => {
              const vals = rows.map((r) => r.values[s.key]);
              const known = vals.map((v, i) => (v === undefined ? -1 : i)).filter((i) => i >= 0);
              const complete = known.length === n;
              const lastI = known[known.length - 1] ?? 0;
              return (
                <g key={s.key}>
                  {series.length === 1 && complete && n > 1 && <path d={`${gappy(vals)} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={seriesColor(s.slot)} fillOpacity={0.1} />}
                  <path d={gappy(vals)} fill="none" stroke={seriesColor(s.slot)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {(n === 1 || !complete) && known.length > 0 && <circle cx={x(lastI)} cy={y(vals[lastI]!)} r={4} fill={seriesColor(s.slot)} stroke="var(--color-card)" strokeWidth={2} />}
                </g>
              );
            })}
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + plotH} stroke="var(--color-muted-foreground)" strokeOpacity={0.5} strokeWidth={1} />
              {series.map((s, si) => {
                const v = stacked ? bands[si]!.top[hover]! : rows[hover]!.values[s.key];
                if (v === undefined) return null;
                return <circle key={s.key} cx={x(hover)} cy={y(v)} r={4} fill={seriesColor(s.slot)} stroke="var(--color-card)" strokeWidth={2} />;
              })}
            </g>
          )}
        </svg>
        {shown && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 z-10 min-w-32 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
            style={x(hover!) > w / 2 ? { right: w - x(hover!) + 8 } : { left: x(hover!) + 8 }}
          >
            <p className="mb-1 text-muted-foreground">{shown.label}</p>
            {[...series].reverse().filter((s) => stacked || shown.values[s.key] !== undefined).map((s) => (
              <p key={s.key} className="flex items-center gap-2">
                <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: seriesColor(s.slot) }} />
                <strong className="tabular-nums">{compact(shown.values[s.key] ?? 0)}{unit ? ` ${unit}` : ''}</strong>
                <span className="text-muted-foreground">{s.name}</span>
              </p>
            ))}
            {reference && (reference.values ? reference.values[shown.x] !== undefined : reference.value !== undefined) && (
              <p className="flex items-center gap-2">
                <span aria-hidden className="h-0 w-3 border-t border-dashed border-muted-foreground" />
                <strong className="tabular-nums">{compact(reference.values ? reference.values[shown.x]! : reference.value!)}</strong>
                <span className="text-muted-foreground">{reference.name}</span>
              </p>
            )}
          </div>
        )}
      </div>
      <Legend series={series} mark={stacked ? 'block' : 'line'} extra={reference ? <ReferenceKey name={reference.name} /> : undefined} />
    </figure>
  );
}

/** Cumulative flow: the series stacked as areas, bottom to top in the order given. */
export function AreaStack(props: Omit<Props, 'stacked' | 'reference'>) {
  return <LineChart {...props} stacked />;
}
