'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addRow, calculate, createApp, deleteApp, deleteRow, draftApp, getApp, listApps, listRows, setAppSharing, type AppDetail, type AppDraft, type AppRow } from '@/lib/apps';
import { useData } from '@/lib/use-data';

const select = 'rounded border border-border bg-background px-2 py-1 text-xs';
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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Apps</h1></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs text-foreground">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { const d = await draftApp(kind, prompt); setDraft(d); setName(d.name); }); }}>
          <div><Label htmlFor="app-kind">Kind</Label>
            <select id="app-kind" className={select} value={kind} onChange={(e) => setKind(e.target.value)}><option value="tracker">Tracker</option><option value="calculator">Calculator</option></select></div>
          <div className="min-w-64 flex-1"><Label htmlFor="app-prompt">Describe what you need</Label><Input id="app-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></div>
          <Button type="submit" size="sm" disabled={!prompt}>Draft with AI</Button>
        </form>
        {draft && (
          <section aria-label="Draft" className="space-y-2 rounded-md border border-border p-3">
            <p className="text-muted-foreground">A draft. Nothing is saved until you save it.</p>
            <div><Label htmlFor="app-name">Name</Label><Input id="app-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <pre className="overflow-x-auto text-xs">{JSON.stringify(draft.spec, null, 2)}</pre>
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
    </div>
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
      <h2 className="font-medium">{detail.app.name}</h2>
      {canEdit && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addRow(id, vals); setVals({}); }); }}>
          {cols.map((c) => (
            <div key={c.key}>
              <Label htmlFor={`col-${c.key}`}>{c.label}</Label>
              {c.type === 'select' ? (
                <select id={`col-${c.key}`} className={select} value={String(vals[c.key] ?? '')} onChange={(e) => setVals({ ...vals, [c.key]: e.target.value })}><option value="">—</option>{(c.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
              ) : c.type === 'checkbox' ? (
                <input id={`col-${c.key}`} type="checkbox" checked={vals[c.key] === true} onChange={(e) => setVals({ ...vals, [c.key]: e.target.checked })} />
              ) : (
                <Input id={`col-${c.key}`} type={c.type === 'date' ? 'date' : 'text'} value={String(vals[c.key] ?? '')} onChange={(e) => setVals({ ...vals, [c.key]: e.target.value })} />
              )}
            </div>
          ))}
          <Button type="submit" size="sm">Add row</Button>
        </form>
      )}
      <table className="text-xs">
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
      <h2 className="font-medium">{detail.app.name}</h2>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void calculate(id, vals).then((r) => setOut(r.values)).catch((err) => toast(errorMessage(err))); }}>
        {inputs.map((i) => <div key={i.key}><Label htmlFor={`in-${i.key}`}>{i.label}</Label><Input id={`in-${i.key}`} inputMode="decimal" placeholder={String(i.default ?? 0)} value={vals[i.key] ?? ''} onChange={(e) => setVals({ ...vals, [i.key]: e.target.value })} /></div>)}
        <Button type="submit" size="sm">Calculate</Button>
      </form>
      {out && <ul>{(detail.spec.outputs ?? []).map((o) => <li key={o.key}>{o.label}: {out[o.key] == null ? '—' : out[o.key]}</li>)}</ul>}
    </section>
  );
}
