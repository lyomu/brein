'use client';

import { useState } from 'react';
import { Button, Dropdown, EmptyState, Field, Heading, Input, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { catalogue, createReport, deleteReport, exportUrl, reports, runReport, scheduleReport, type ReportResult } from '@/lib/reports';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);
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
    <Page title="Reports">
        {arr(cat.data).length === 0 ? (
          <EmptyState icon="summarize" title="Reports are for people who manage the workspace" description="Ask an owner or admin for access to the reporting data." />
        ) : (
          <form
            className="mb-4 flex flex-wrap items-end gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await createReport({ name, dataset, groupBy, measure, shared: false });
                setName('');
              });
            }}
          >
            <Field id="rep-name" label="Report name"><Input id="rep-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field id="rep-dataset" label="What to report on">
              <Dropdown id="rep-dataset" className="w-auto min-w-40" value={dataset} onChange={(v) => { setDataset(v); setGroupBy(''); setMeasure('count'); }} options={[{ value: '', label: 'Choose…' }, ...arr(cat.data).map((d) => ({ value: d.key, label: d.label }))]} /></Field>
            <Field id="rep-group" label="Group by">
              <Dropdown id="rep-group" className="w-auto min-w-40" value={groupBy} onChange={(v) => setGroupBy(v)} options={[{ value: '', label: 'Choose…' }, ...(chosen?.groups ?? []).map((g) => ({ value: g, label: words(g) }))]} /></Field>
            <Field id="rep-measure" label="Measure">
              <Dropdown id="rep-measure" className="w-auto min-w-40" value={measure} onChange={(v) => setMeasure(v)} options={[...(chosen?.measures ?? ['count']).map((m) => ({ value: m, label: words(m) }))]} /></Field>
            <Button type="submit" size="sm" disabled={!name || !dataset || !groupBy}>Save report</Button>
          </form>
        )}
        <ul className="space-y-1 text-sm text-foreground">
          {arr(list.data).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{r.name} · {r.dataset} by {words(r.groupBy)} ({words(r.measure)}){r.schedule ? ` · ${r.schedule}` : ''}</span>
              <Button size="sm" variant="outline" aria-label={`Run ${r.name}`} onClick={() => void runReport(r.id).then(setResult).catch((err) => toast(errorMessage(err)))}>Run</Button>
              <a className="text-sm underline" href={exportUrl(r.id)} download aria-label={`Download ${r.name} as CSV`}>CSV</a>
              <Dropdown aria-label={`Schedule for ${r.name}`} className="w-auto min-w-40" value={r.schedule ?? 'off'} onChange={(v) => void act(() => scheduleReport(r.id, v))} options={[{ value: 'off', label: 'Not scheduled' }, { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
              {r.mine && <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => void act(() => deleteReport(r.id))}>Delete</Button>}
            </li>
          ))}
        </ul>
        {result && (
          <section aria-label="Result" className="mt-4">
            <Heading as="h2" size="card">{result.name}</Heading>
            {result.rows.length === 0 ? <p className="text-xs text-muted-foreground">No data.</p> : (
              <table className="mt-1 text-sm text-foreground">
                <thead><tr><th scope="col" className="pr-6 text-left">{words(result.groupBy)}</th><th scope="col" className="text-left">{words(result.measure)}</th></tr></thead>
                <tbody>{result.rows.map((row) => <tr key={row.label}><td className="pr-6">{row.label}</td><td>{row.value}</td></tr>)}</tbody>
              </table>
            )}
          </section>
        )}
      </Page>
  );
}
