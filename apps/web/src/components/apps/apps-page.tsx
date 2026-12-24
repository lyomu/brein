'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Dropdown, EmptyState, Field, FormRow, Icon, Input, List, ListRow, Page, Section, toast } from '@company-brain/design-system';

import { ActionMenu } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { addRow, calculate, createApp, deleteApp, deleteRow, draftApp, getApp, listApps, listRows, listVersions, restoreVersion, setAppSharing, type AppDetail, type AppDraft, type AppRow, type AppSummary, type AppVersion } from '@/lib/apps';
import { shortDate } from '@/lib/dates';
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
  const [history, setHistory] = useState<AppSummary | null>(null);

  const act = async (f: () => Promise<unknown>, done?: string) => {
    try { await f(); if (done) toast(done); void apps.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <Page title="Apps" description="Small trackers and calculators your team can share. Describe one and the AI drafts it for you to check.">
        <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void act(async () => { const d = await draftApp(kind, prompt); setDraft(d); setName(d.name); }); }}>
          <Field id="app-kind" label="Kind">
            <Dropdown id="app-kind" className="w-auto min-w-40" value={kind} onChange={(v) => setKind(v)} options={[{ value: 'tracker', label: 'Tracker' }, { value: 'calculator', label: 'Calculator' }]} /></Field>
          <Field id="app-prompt" label="Describe what you need" className="min-w-64 flex-1"><Input id="app-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={!prompt}>Draft with AI</Button>
        </form>
        {draft && (
          <Section title="Draft" size="card" description="A draft. Nothing is saved until you save it." className="rounded-lg border border-border bg-card p-4">
            <Field id="app-name" label="Name"><Input id="app-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <pre className="overflow-x-auto text-sm">{JSON.stringify(draft.spec, null, 2)}</pre>
            <Button size="sm" onClick={() => void act(async () => { await createApp({ name, kind: draft.kind, spec: draft.spec }); setDraft(null); setPrompt(''); }, 'App saved.')}>Save app</Button>
          </Section>
        )}
        {arr(apps.data).length === 0 && !draft && <EmptyState icon="widgets" title="No apps yet" description="Describe a tracker or calculator above and the AI will draft one for you to check." />}
        {arr(apps.data).length > 0 && (
          <List>
            {arr(apps.data).map((a) => (
              <ListRow
                key={a.id}
                leading={<Icon name={a.kind === 'tracker' ? 'table_chart' : 'calculate'} className="text-muted-foreground" />}
                title={a.name}
                detail={`${a.kind === 'tracker' ? 'Tracker' : 'Calculator'} by ${a.ownerName}, changed ${shortDate(a.updatedAt)}`}
                meta={a.visibility === 'workspace' ? 'Shared with everyone' : 'Private'}
                actions={
                  <>
                    <Button size="sm" variant="outline" aria-label={`Open ${a.name}`} onClick={() => void getApp(a.id).then(setOpen).catch((e) => toast.error(errorMessage(e)))}>Open</Button>
                    <ActionMenu
                      label={`Actions for ${a.name}`}
                      actions={[
                        { label: 'Earlier versions', icon: 'history', hidden: a.role === 'viewer', onSelect: () => setHistory(a) },
                        { label: a.visibility === 'workspace' ? 'Make private' : 'Share with everyone', icon: a.visibility === 'workspace' ? 'lock' : 'group', hidden: a.role !== 'owner', onSelect: () => void act(() => setAppSharing(a.id, a.visibility === 'workspace' ? 'private' : 'workspace')) },
                        { label: 'Delete', icon: 'delete', hidden: a.role !== 'owner', onSelect: () => void act(async () => { await deleteApp(a.id); if (open?.app.id === a.id) setOpen(null); }, 'App deleted.') },
                      ]}
                    />
                  </>
                }
              />
            ))}
          </List>
        )}
        {open && (open.app.kind === 'tracker' ? <TrackerView key={`${open.app.id}-${open.app.version}`} detail={open} /> : <CalculatorView key={`${open.app.id}-${open.app.version}`} detail={open} />)}
        <Dialog open={!!history} onOpenChange={(o) => { if (!o) setHistory(null); }}>
          <DialogContent size="sm">{history && <Versions app={history} onRestored={(d) => { setHistory(null); setOpen(d); void apps.reload(); }} />}</DialogContent>
        </Dialog>
    </Page>
  );
}

/** Earlier versions of an app. Bringing one back saves it as the newest, so nothing is lost. */
function Versions({ app, onRestored }: { app: AppSummary; onRestored: (detail: AppDetail) => void }) {
  const versions = useData(`app-versions-${app.id}`, () => listVersions(app.id), [] as AppVersion[]);
  const [busy, setBusy] = useState(false);
  async function restore(version: number) {
    setBusy(true);
    try {
      const d = await restoreVersion(app.id, version);
      toast(`Version ${version} is back.`);
      onRestored(d);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle>Versions of {app.name}</DialogTitle>
        <DialogDescription>Restoring one saves it as the newest version. Rows people added are not touched.</DialogDescription>
      </DialogHeader>
      {versions.error && <p role="alert" className="text-sm text-destructive">{versions.error}</p>}
      <List>
        {arr(versions.data).map((v) => (
          <ListRow key={v.version} title={`Version ${v.version}`} detail={`${v.savedByName}, ${shortDate(v.savedAt)}`} meta={v.version === app.version && 'In use'} actions={v.version !== app.version && <Button size="sm" variant="outline" disabled={busy} aria-label={`Restore version ${v.version}`} onClick={() => void restore(v.version)}>Restore</Button>} />
        ))}
      </List>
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
    <Section title={detail.app.name}>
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
    </Section>
  );
}

function CalculatorView({ detail }: { detail: AppDetail }) {
  const id = detail.app.id;
  const inputs = detail.spec.inputs ?? [];
  const [vals, setVals] = useState<Record<string, string>>({});
  const [out, setOut] = useState<Record<string, number | null> | null>(null);
  return (
    <Section title={detail.app.name}>
      <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void calculate(id, vals).then((r) => setOut(r.values)).catch((err) => toast(errorMessage(err))); }}>
        {inputs.map((i) => <Field key={i.key} id={`in-${i.key}`} label={i.label}><Input id={`in-${i.key}`} inputMode="decimal" placeholder={String(i.default ?? 0)} value={vals[i.key] ?? ''} onChange={(e) => setVals({ ...vals, [i.key]: e.target.value })} /></Field>)}
        <Button type="submit" size="sm">Calculate</Button>
      </form>
      {out && <ul>{(detail.spec.outputs ?? []).map((o) => <li key={o.key}>{o.label}: {out[o.key] == null ? '—' : out[o.key]}</li>)}</ul>}
    </Section>
  );
}
