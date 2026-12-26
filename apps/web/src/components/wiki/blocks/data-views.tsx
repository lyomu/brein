'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Icon, cn } from '@company-brain/design-system';

import { chartData, type ChartPoint } from '@/lib/wiki/chart';
import { dataViewHref, dataViewTitle, type ChartAttrs, type ChartKind, type DataViewAttrs } from '@/lib/wiki/nodes';

import { taskHref } from '@/lib/work';

import { getJson } from './context';

type Project = { id: string; name: string; status: string; ownerName?: string | null; startDate?: string | null; targetDate?: string | null; taskCount: number; doneCount: number; health?: string | null };
type Goal = { id: string; title: string; ownerName?: string | null; progress: number; health?: string | null; archived: boolean; periodEnd?: string | null };
type Task = { id: string; key: string; title: string; dueDate?: string | null; statusKind: string };

const HEALTH: Record<string, string> = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track' };
const shortDate = (iso?: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—');

/** A live view of company data: fetched as whoever is reading, so they only see what they can open. */
export function DataViewView(props: ReactNodeViewProps) {
  const a = props.node.attrs as DataViewAttrs;
  const [rows, setRows] = useState<Project[] | Goal[] | Task[] | null | 'denied'>(null);
  useEffect(() => {
    let live = true;
    const url =
      a.source === 'goals' ? '/api/v1/work/goals' : a.source === 'calendar' ? `/api/v1/work/projects/${encodeURIComponent(a.projectId)}/tasks` : '/api/v1/work/projects';
    void getJson<unknown[]>(url).then((r) => live && setRows(Array.isArray(r) ? (r as Project[]) : 'denied'));
    return () => {
      live = false;
    };
  }, [a.source, a.projectId]);

  let body: React.ReactNode;
  if (rows === null) body = <p className="text-sm text-muted-foreground">Loading…</p>;
  else if (rows === 'denied') body = <p className="text-sm text-muted-foreground">You don’t have access to this, or it no longer exists.</p>;
  else if (a.source === 'goals') body = <GoalsTable goals={(rows as Goal[]).filter((g) => !g.archived).slice(0, a.limit)} />;
  else if (a.source === 'calendar') body = <DueCalendar tasks={rows as Task[]} />;
  else if (a.layout === 'timeline') body = <ProjectTimeline projects={rows as Project[]} />;
  else body = <ProjectsTable projects={(rows as Project[]).slice(0, a.limit)} />;

  return (
    <NodeViewWrapper data-type="data-view" contentEditable={false} className={cn('rounded-md border border-border p-2', props.selected && 'ring-2 ring-primary/40')}>
      <div className="mb-1.5 flex items-center gap-2 text-sm font-medium">
        <Icon name={a.source === 'goals' ? 'flag' : a.source === 'calendar' ? 'calendar_month' : a.layout === 'timeline' ? 'view_timeline' : 'table_view'} size={16} className="text-muted-foreground" />
        <Link href={dataViewHref(a)} className="text-foreground hover:underline">{dataViewTitle(a)}</Link>
      </div>
      <div className="overflow-x-auto">{body}</div>
    </NodeViewWrapper>
  );
}

function ProjectsTable({ projects }: { projects: Project[] }) {
  if (projects.length === 0) return <p className="text-sm text-muted-foreground">No projects you can open.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-muted-foreground">
        <tr><th className="py-1 font-medium">Name</th><th className="font-medium">Lead</th><th className="font-medium">Health</th><th className="font-medium">Target</th><th className="text-right font-medium">Progress</th></tr>
      </thead>
      <tbody>
        {projects.map((p) => (
          <tr key={p.id} className="border-t border-border">
            <td className="py-1"><Link href={`/work/projects/${p.id}`} className="text-foreground hover:underline">{p.name}</Link></td>
            <td className="text-body">{p.ownerName ?? '—'}</td>
            <td className="text-body">{p.health ? HEALTH[p.health] ?? p.health : '—'}</td>
            <td className="text-body">{shortDate(p.targetDate)}</td>
            <td className="text-right tabular-nums text-body">{p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GoalsTable({ goals }: { goals: Goal[] }) {
  if (goals.length === 0) return <p className="text-sm text-muted-foreground">No goals you can see.</p>;
  return (
    <ul className="space-y-1.5 text-xs">
      {goals.map((g) => (
        <li key={g.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-foreground">{g.title}</span>
          {g.health && <span className="text-muted-foreground">{HEALTH[g.health] ?? g.health}</span>}
          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${g.progress}% done`}>
            <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, g.progress))}%` }} />
          </span>
          <span className="w-9 text-right tabular-nums text-body">{g.progress}%</span>
        </li>
      ))}
    </ul>
  );
}

/** Projects as bars across the months they run (start to target date). */
function ProjectTimeline({ projects }: { projects: Project[] }) {
  const dated = projects.filter((p) => p.startDate || p.targetDate).slice(0, 30);
  if (dated.length === 0) return <p className="text-sm text-muted-foreground">No projects with dates yet.</p>;
  const t = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).getTime();
  const starts = dated.map((p) => t(p.startDate ?? p.targetDate!));
  const ends = dated.map((p) => t(p.targetDate ?? p.startDate!));
  const min = Math.min(...starts);
  const max = Math.max(...ends, min + 86_400_000);
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  return (
    <div className="space-y-1 text-xs">
      <div className="flex justify-between text-muted-foreground">
        <span>{new Date(min).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>
        <span>{new Date(max).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>
      </div>
      {dated.map((p, i) => (
        <div key={p.id} className="grid grid-cols-[10rem_1fr] items-center gap-2">
          <Link href={`/work/projects/${p.id}`} className="truncate text-foreground hover:underline">{p.name}</Link>
          <div className="relative h-4 rounded bg-secondary">
            <span
              title={`${p.name}: ${shortDate(p.startDate)} – ${shortDate(p.targetDate)}`}
              className="absolute top-0.5 h-3 rounded bg-primary"
              style={{ left: `${pct(starts[i]!)}%`, width: `${Math.max(1.5, pct(ends[i]!) - pct(starts[i]!))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** This month's due dates on a calendar grid, with earlier and later months a click away. */
function DueCalendar({ tasks }: { tasks: Task[] }) {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const byDay = new Map<string, Task[]>();
  for (const t of tasks) if (t.dueDate) byDay.set(t.dueDate.slice(0, 10), [...(byDay.get(t.dueDate.slice(0, 10)) ?? []), t]);
  const first = (month.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => i - first + 1);
  const key = (d: number) => `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return (
    <div className="text-xs">
      <div className="mb-1 flex items-center gap-2">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><Icon name="chevron_left" size={16} /></button>
        <span className="font-medium text-foreground">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><Icon name="chevron_right" size={16} /></button>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded border border-border bg-border">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="bg-secondary px-1 py-0.5 text-muted-foreground">{d}</span>)}
        {cells.map((d, i) => (
          <div key={i} className="min-h-14 bg-background p-1">
            {d >= 1 && d <= days && (
              <>
                <span className="text-muted-foreground">{d}</span>
                {(byDay.get(key(d)) ?? []).slice(0, 3).map((t) => (
                  <Link key={t.id} href={taskHref(t.key)} title={t.title} className={cn('mt-0.5 block truncate rounded bg-primary-subtle px-1 text-foreground', t.statusKind === 'completed' && 'line-through opacity-60')}>
                    {t.title}
                  </Link>
                ))}
                {(byDay.get(key(d))?.length ?? 0) > 3 && <span className="text-muted-foreground">+{byDay.get(key(d))!.length - 3} more</span>}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The tables on the page, for a chart to choose from, labelled by their header row. */
function tablesIn(doc: PMNode): { id: string; label: string; node: PMNode }[] {
  const out: { id: string; label: string; node: PMNode }[] = [];
  doc.descendants((node) => {
    if (node.type.name === 'table') {
      const head = node.firstChild?.textBetween(0, node.firstChild.content.size, ' · ').slice(0, 40) ?? 'Table';
      out.push({ id: String(node.attrs.blockId ?? ''), label: head || 'Table', node });
      return false;
    }
    return true;
  });
  return out;
}

/** A chart drawn from a table on the page; it redraws as the table changes. */
export function ChartView(props: ReactNodeViewProps) {
  const a = props.node.attrs as ChartAttrs;
  const editable = props.editor.isEditable;
  const [, setV] = useState(0);
  const [asTable, setAsTable] = useState(false);
  useEffect(() => {
    const bump = () => setV((n) => n + 1);
    props.editor.on('update', bump);
    return () => {
      props.editor.off('update', bump);
    };
  }, [props.editor]);

  const tables = tablesIn(props.editor.state.doc);
  const table = tables.find((t) => t.id && t.id === a.tableId) ?? (a.tableId ? undefined : tables[0]);
  const data = table ? chartData(table.node.toJSON(), a.labelCol, a.valueCol) : null;
  const columns = data?.columns ?? [];

  return (
    <NodeViewWrapper data-type="chart" contentEditable={false} className={cn('wiki-chart rounded-md border border-border p-3', props.selected && 'ring-2 ring-primary/40')}>
      {editable && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <label className="flex items-center gap-1">
            Table
            <select className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={table?.id ?? ''} onChange={(e) => props.updateAttributes({ tableId: e.target.value })}>
              {tables.length === 0 && <option value="">No tables on this page</option>}
              {tables.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {columns.length > 0 && (
            <>
              <label className="flex items-center gap-1">
                Labels
                <select className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={a.labelCol} onChange={(e) => props.updateAttributes({ labelCol: Number(e.target.value) })}>
                  {columns.map((c, i) => <option key={i} value={i}>{c || `Column ${i + 1}`}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1">
                Values
                <select className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={a.valueCol} onChange={(e) => props.updateAttributes({ valueCol: Number(e.target.value) })}>
                  {columns.map((c, i) => <option key={i} value={i}>{c || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="flex items-center gap-1">
            Type
            <select className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={a.kind} onChange={(e) => props.updateAttributes({ kind: e.target.value as ChartKind })}>
              <option value="bar">Vertical bars</option>
              <option value="hbar">Horizontal bars</option>
              <option value="line">Line</option>
              <option value="donut">Donut</option>
              <option value="number">Number</option>
            </select>
          </label>
          <input
            aria-label="Chart title"
            value={a.title}
            placeholder="Title"
            maxLength={120}
            onChange={(e) => props.updateAttributes({ title: e.target.value })}
            className="min-w-24 flex-1 rounded border border-border bg-background px-1 py-0.5 text-foreground"
          />
        </div>
      )}
      {a.title && <p className="mb-1 text-sm font-medium text-foreground">{a.title}</p>}
      {!data || data.points.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tables.length ? 'The chosen value column has no numbers yet.' : 'Add a table to this page, then choose it here.'}</p>
      ) : asTable ? (
        <PointsTable points={data.points} label={columns[a.labelCol] ?? 'Label'} value={columns[a.valueCol] ?? 'Value'} />
      ) : (
        <ChartBody kind={a.kind} points={data.points} valueName={columns[a.valueCol] ?? 'Value'} />
      )}
      {data && data.points.length > 0 && a.kind !== 'number' && (
        <button type="button" className="mt-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setAsTable((v) => !v)}>
          {asTable ? 'Show chart' : 'Show as table'}
        </button>
      )}
    </NodeViewWrapper>
  );
}

function PointsTable({ points, label, value }: { points: ChartPoint[]; label: string; value: string }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-muted-foreground"><tr><th className="py-1 font-medium">{label}</th><th className="text-right font-medium">{value}</th></tr></thead>
      <tbody>{points.map((p, i) => <tr key={i} className="border-t border-border"><td className="py-1 text-body">{p.label}</td><td className="text-right tabular-nums text-body">{p.value.toLocaleString()}</td></tr>)}</tbody>
    </table>
  );
}

/** The validated categorical order (dataviz reference palette), light and dark steps as CSS variables. */
const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)', 'var(--series-7)', 'var(--series-8)'];

/** Eight slices at most: the rest fold into "Other", never a ninth colour. */
function foldOther(points: ChartPoint[]): ChartPoint[] {
  if (points.length <= 8) return points;
  const sorted = [...points].sort((x, y) => y.value - x.value);
  const rest = sorted.slice(7).reduce((s, p) => s + p.value, 0);
  return [...sorted.slice(0, 7), { label: 'Other', value: rest }];
}

function ChartBody({ kind, points, valueName }: { kind: ChartKind; points: ChartPoint[]; valueName: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const fmt = (v: number) => v.toLocaleString();

  if (kind === 'number') {
    const total = points.reduce((s, p) => s + p.value, 0);
    return (
      <div>
        <p className="text-page-title font-bold tabular-nums text-foreground">{fmt(total)}</p>
        <p className="text-xs text-muted-foreground">Total {valueName.toLowerCase()} across {points.length} row{points.length === 1 ? '' : 's'}</p>
      </div>
    );
  }

  if (kind === 'donut') {
    const slices = foldOther(points.filter((p) => p.value > 0));
    const total = slices.reduce((s, p) => s + p.value, 0) || 1;
    let angle = -Math.PI / 2;
    const r = 40;
    return (
      <div className="flex flex-wrap items-center gap-4">
        <svg viewBox="0 0 100 100" className="size-36" role="img" aria-label={`${valueName} by ${slices.length} groups`}>
          {slices.map((p, i) => {
            const sweep = (p.value / total) * Math.PI * 2;
            const start = angle;
            angle += sweep;
            const large = sweep > Math.PI ? 1 : 0;
            const [x1, y1, x2, y2] = [50 + r * Math.cos(start), 50 + r * Math.sin(start), 50 + r * Math.cos(angle), 50 + r * Math.sin(angle)];
            return (
              <path
                key={i}
                d={slices.length === 1 ? `M 50 ${50 - r} A ${r} ${r} 0 1 1 49.99 ${50 - r}` : `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`}
                fill="none"
                stroke={SERIES[i]}
                strokeWidth={hover === i ? 16 : 14}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${p.label}: ${fmt(p.value)} (${Math.round((p.value / total) * 100)}%)`}</title>
              </path>
            );
          })}
        </svg>
        <ul className="space-y-1 text-xs">
          {slices.map((p, i) => (
            <li key={i} className="flex items-center gap-1.5 text-body">
              <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: SERIES[i] }} />
              {p.label} <span className="tabular-nums text-muted-foreground">{fmt(p.value)}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const max = Math.max(...points.map((p) => p.value), 0) || 1;
  const min = Math.min(0, ...points.map((p) => p.value));
  const span = max - min || 1;

  if (kind === 'hbar') {
    return (
      <ul className="space-y-1.5 text-xs" aria-label={`${valueName} by label`}>
        {points.map((p, i) => (
          <li key={i} className="grid grid-cols-[8rem_1fr_auto] items-center gap-2" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="truncate text-body">{p.label}</span>
            <span className="h-3 rounded-r-[4px] bg-[var(--series-1)]" style={{ width: `${Math.max(1, (Math.max(0, p.value) / max) * 100)}%`, opacity: hover === null || hover === i ? 1 : 0.6 }} />
            <span className="tabular-nums text-muted-foreground">{fmt(p.value)}</span>
          </li>
        ))}
      </ul>
    );
  }

  const W = 320;
  const H = 140;
  const pad = 4;
  const step = (W - pad * 2) / points.length;
  const y = (v: number) => H - ((v - min) / span) * (H - 16);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full" role="img" aria-label={`${valueName} by label, ${points.length} points`}>
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        {kind === 'line' ? (
          <>
            <polyline
              points={points.map((p, i) => `${pad + step * i + step / 2},${y(p.value)}`).join(' ')}
              fill="none"
              stroke="var(--series-1)"
              strokeWidth="2"
            />
            {points.map((p, i) => (
              <circle key={i} cx={pad + step * i + step / 2} cy={y(p.value)} r={hover === i ? 5 : 4} fill="var(--series-1)" stroke="var(--background)" strokeWidth="2" />
            ))}
          </>
        ) : (
          points.map((p, i) => {
            const top = y(Math.max(0, p.value));
            const h = Math.max(1, Math.abs(y(p.value) - y(0)));
            return <rect key={i} x={pad + step * i + 2} y={top} width={Math.max(2, step - 4)} height={h} rx={4} fill="var(--series-1)" opacity={hover === null || hover === i ? 1 : 0.6} />;
          })
        )}
        {points.map((p, i) => (
          <rect key={`hit-${i}`} x={pad + step * i} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <title>{`${p.label}: ${fmt(p.value)}`}</title>
          </rect>
        ))}
        {points.length <= 12 &&
          points.map((p, i) => (
            <text key={`l-${i}`} x={pad + step * i + step / 2} y={H + 14} textAnchor="middle" fontSize="9" fill="var(--muted-foreground)">
              {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
            </text>
          ))}
      </svg>
      {hover !== null && points[hover] && (
        <p className="pointer-events-none absolute top-0 right-0 rounded bg-popover px-2 py-1 text-xs text-foreground shadow-overlay">
          {points[hover]!.label}: <span className="tabular-nums">{fmt(points[hover]!.value)}</span>
        </p>
      )}
    </div>
  );
}
