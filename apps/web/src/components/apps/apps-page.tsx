'use client';

import { useState } from 'react';
import { Button, Dropdown, EmptyState, Field, Heading, Input, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addRow, calculate, createApp, deleteApp, deleteRow, draftApp, getApp, listApps, listRows, setAppSharing, type AppDetail, type AppDraft, type AppRow } from '@/lib/apps';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);

/** AI → Apps: small trackers and calculators. A model can draft one; a person reads it and saves it. */
export function AppsPage() {
  const apps = useData('apps', () => listApps(), []);
  const [open, setOpen] = useState<AppDetail | null>(null);
  const [kind, setKind] = useState('tracker');
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState<AppDraft | null>(null);
  const [name, setName] = useState('');

  const act = async (f: () => Promise<unknown>, done?: string) => {
    try { await f(); if (done) toast(done); void apps.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <Page title="Apps"><div className="space-y-6 text-sm text-foreground">
        <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void act(async () => { const d = await draftApp(kind, prompt); setDraft(d); setName(d.name); }); }}>
          <Field id="app-kind" label="Kind">
            <Dropdown id="app-kind" className="w-auto min-w-40" value={kind} onChange={(v) => setKind(v)} options={[{ value: 'tracker', label: 'Tracker' }, { value: 'calculator', label: 'Calculator' }]} /></Field>
          <Field id="app-prompt" label="Describe what you need" className="min-w-64 flex-1"><Input id="app-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={!prompt}>Draft with AI</Button>
        </form>
        {draft && (
          <section aria-label="Draft" className="space-y-2 rounded-md border border-border p-3">
            <p className="text-muted-foreground">A draft. Nothing is saved until you save it.</p>
            <Field id="app-name" label="Name"><Input id="app-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <pre className="overflow-x-auto text-sm">{JSON.stringify(draft.spec, null, 2)}</pre>
            <Button size="sm" onClick={() => void act(async () => { await createApp({ name, kind: draft.kind, spec: draft.spec }); setDraft(null); setPrompt(''); }, 'App saved.')}>Save app</Button>
          </section>
        )}
        {arr(apps.data).length === 0 && !draft && <EmptyState icon="widgets" title="No apps yet" description="Describe a tracker or calculator above and the AI will draft one for you to check." />}
        <ul className="space-y-1">
          {arr(apps.data).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{a.name} · {a.kind} · version {a.version} · {a.role} · {a.visibility === 'workspace' ? 'shared with everyone' : 'private'}</span>
              <Button size="sm" variant="outline" aria-label={`Open ${a.name}`} onClick={() => void getApp(a.id).then(setOpen).catch((e) => toast(errorMessage(e)))}>Open</Button>
              {a.role === 'owner' && <Button size="sm" variant="ghost" aria-label={`Share ${a.name} with everyone`} onClick={() => void act(() => setAppSharing(a.id, a.visibility === 'workspace' ? 'private' : 'workspace'))}>{a.visibility === 'workspace' ? 'Make private' : 'Share with everyone'}</Button>}
              {a.role === 'owner' && <Button size="sm" variant="ghost" aria-label={`Delete ${a.name}`} onClick={() => void act(async () => { await deleteApp(a.id); if (open?.app.id === a.id) setOpen(null); }, 'App deleted.')}>Delete</Button>}
            </li>
          ))}
        </ul>
        {open && (open.app.kind === 'tracker' ? <TrackerView detail={open} /> : <CalculatorView detail={open} />)}
      </div>
    </Page>
  );
}

function TrackerView({ detail }: { detail: AppDetail }) {
  const id = detail.app.id;
  const rows = useData(`app-rows-${id}`, () => listRows(id), [] as AppRow[]);
  const [vals, setVals] = useState<Record<string, unknown>>({});
  const cols = detail.spec.columns ?? [];
  const canEdit = detail.app.role !== 'viewer';
  const act = async (f: () => Promise<unknown>) => { try { await f(); void rows.reload(); } catch (e) { toast(errorMessage(e)); } };
  return (
    <section aria-label={detail.app.name} className="space-y-2">
      <Heading size="section">{detail.app.name}</Heading>
      {canEdit && (
        <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addRow(id, vals); setVals({}); }); }}>
          {cols.map((c) => (
            <Field key={c.key} id={`col-${c.key}`} label={c.label}>
              {c.type === 'select' ? (
                <Dropdown id={`col-${c.key}`} className="w-auto min-w-40" value={String(vals[c.key] ?? '')} onChange={(v) => setVals({ ...vals, [c.key]: v })} options={[{ value: '', label: '—' }, ...(c.options ?? []).map((o) => ({ value: o, label: o }))]} />
              ) : c.type === 'checkbox' ? (
                <input id={`col-${c.key}`} type="checkbox" checked={vals[c.key] === true} onChange={(e) => setVals({ ...vals, [c.key]: e.target.checked })} />
              ) : (
                <Input id={`col-${c.key}`} type={c.type === 'date' ? 'date' : 'text'} value={String(vals[c.key] ?? '')} onChange={(e) => setVals({ ...vals, [c.key]: e.target.value })} />
              )}
            </Field>
          ))}
          <Button type="submit" size="sm">Add row</Button>
        </form>
      )}
      <table className="text-sm">
        <thead><tr>{cols.map((c) => <th key={c.key} scope="col" className="pr-4 text-left">{c.label}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {arr(rows.data).map((r) => (
            <tr key={r.id}>
              {cols.map((c) => <td key={c.key} className="pr-4">{c.type === 'checkbox' ? (r.data[c.key] ? 'Yes' : '') : String(r.data[c.key] ?? '')}</td>)}
              <td>{canEdit && <Button size="sm" variant="ghost" aria-label="Delete row" onClick={() => void act(() => deleteRow(id, r.id))}>Delete</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CalculatorView({ detail }: { detail: AppDetail }) {
  const id = detail.app.id;
  const inputs = detail.spec.inputs ?? [];
  const [vals, setVals] = useState<Record<string, string>>({});
  const [out, setOut] = useState<Record<string, number | null> | null>(null);
  return (
    <section aria-label={detail.app.name} className="space-y-2">
      <Heading size="section">{detail.app.name}</Heading>
      <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void calculate(id, vals).then((r) => setOut(r.values)).catch((err) => toast(errorMessage(err))); }}>
        {inputs.map((i) => <Field key={i.key} id={`in-${i.key}`} label={i.label}><Input id={`in-${i.key}`} inputMode="decimal" placeholder={String(i.default ?? 0)} value={vals[i.key] ?? ''} onChange={(e) => setVals({ ...vals, [i.key]: e.target.value })} /></Field>)}
        <Button type="submit" size="sm">Calculate</Button>
      </form>
      {out && <ul>{(detail.spec.outputs ?? []).map((o) => <li key={o.key}>{o.label}: {out[o.key] == null ? '—' : out[o.key]}</li>)}</ul>}
    </section>
  );
}
