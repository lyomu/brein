'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { catalogue, createReport, deleteReport, exportUrl, reports, runReport, scheduleReport, type ReportResult } from '@/lib/reports';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);
const select = 'rounded border border-border bg-background px-2 py-1 text-xs';
const words = (s: string) => s.replace(/_/g, ' ');

/** Insights → Reports: build a report from the catalogue, run it, export it, schedule it. */
export function ReportsPage() {
  const cat = useData('report-catalogue', () => catalogue(), []);
  const list = useData('reports', () => reports(), []);
  const [name, setName] = useState('');
  const [dataset, setDataset] = useState('');
  const [groupBy, setGroupBy] = useState('');
  const [measure, setMeasure] = useState('count');
  const [result, setResult] = useState<ReportResult | null>(null);
  const chosen = arr(cat.data).find((d) => d.key === dataset);

  const act = async (f: () => Promise<unknown>) => {
    try {
      await f();
      void list.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Reports</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {arr(cat.data).length === 0 ? (
          <EmptyState icon="summarize" title="Reports are for people who manage the workspace" description="Ask an owner or admin for access to the reporting data." />
        ) : (
          <form
            className="mb-4 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await createReport({ name, dataset, groupBy, measure, shared: false });
                setName('');
              });
            }}
          >
            <div><Label htmlFor="rep-name">Report name</Label><Input id="rep-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><Label htmlFor="rep-dataset">What to report on</Label>
              <select id="rep-dataset" className={select} value={dataset} onChange={(e) => { setDataset(e.target.value); setGroupBy(''); setMeasure('count'); }}>
                <option value="">Choose…</option>
                {arr(cat.data).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select></div>
            <div><Label htmlFor="rep-group">Group by</Label>
              <select id="rep-group" className={select} value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                <option value="">Choose…</option>
                {(chosen?.groups ?? []).map((g) => <option key={g} value={g}>{words(g)}</option>)}
              </select></div>
            <div><Label htmlFor="rep-measure">Measure</Label>
              <select id="rep-measure" className={select} value={measure} onChange={(e) => setMeasure(e.target.value)}>
                {(chosen?.measures ?? ['count']).map((m) => <option key={m} value={m}>{words(m)}</option>)}
              </select></div>
            <Button type="submit" size="sm" disabled={!name || !dataset || !groupBy}>Save report</Button>
          </form>
        )}
        <ul className="space-y-1 text-xs text-foreground">
          {arr(list.data).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{r.name} · {r.dataset} by {words(r.groupBy)} ({words(r.measure)}){r.schedule ? ` · ${r.schedule}` : ''}</span>
              <Button size="sm" variant="outline" aria-label={`Run ${r.name}`} onClick={() => void runReport(r.id).then(setResult).catch((err) => toast(errorMessage(err)))}>Run</Button>
              <a className="text-xs underline" href={exportUrl(r.id)} download aria-label={`Download ${r.name} as CSV`}>CSV</a>
              <select aria-label={`Schedule for ${r.name}`} className={select} value={r.schedule ?? 'off'} onChange={(e) => void act(() => scheduleReport(r.id, e.target.value))}>
                <option value="off">Not scheduled</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              {r.mine && <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => void act(() => deleteReport(r.id))}>Delete</Button>}
            </li>
          ))}
        </ul>
        {result && (
          <section aria-label="Result" className="mt-4">
            <h2 className="text-xs font-medium text-foreground">{result.name}</h2>
            {result.rows.length === 0 ? <p className="text-xs text-muted-foreground">No data.</p> : (
              <table className="mt-1 text-xs text-foreground">
                <thead><tr><th scope="col" className="pr-6 text-left">{words(result.groupBy)}</th><th scope="col" className="text-left">{words(result.measure)}</th></tr></thead>
                <tbody>{result.rows.map((row) => <tr key={row.label}><td className="pr-6">{row.label}</td><td>{row.value}</td></tr>)}</tbody>
              </table>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
