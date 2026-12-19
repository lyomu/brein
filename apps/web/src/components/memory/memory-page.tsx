'use client';

import { useState } from 'react';
import { Badge, Button, EmptyState, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  correctMemory, createMemory, deleteMemory, KIND_LABEL, listMemory, SCOPE_LABEL,
  type MemoryEntry, type MemoryKind, type MemoryScope,
} from '@/lib/memory';
import { useData } from '@/lib/use-data';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const kinds = Object.keys(KIND_LABEL).filter((k) => k !== 'conversational') as MemoryKind[];

/** Knowledge → Memory: what the company has deliberately written down. Corrections keep history; deleting really deletes. */
export function MemoryPage() {
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const data = useData(`memory:${kind}:${q}`, () => listMemory(kind || undefined, q || undefined), []);
  const list = Array.isArray(data.data) ? data.data : [];
  const reload = () => void data.reload();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Memory</h1>
        <Button size="sm" onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : 'Add a memory'}</Button>
      </header>
      <div className="flex shrink-0 flex-wrap items-end gap-2 border-b border-border px-4 py-2">
        <div>
          <Label htmlFor="mem-search">Search</Label>
          <Input id="mem-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words in a memory" />
        </div>
        <div>
          <Label htmlFor="mem-kind">Kind</Label>
          <select id="mem-kind" className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All kinds</option>
            {(Object.keys(KIND_LABEL) as MemoryKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {adding && <AddForm onDone={() => { setAdding(false); reload(); }} />}
        {data.error && <p role="alert" className="text-sm text-destructive">{data.error}</p>}
        {list.length === 0 && !data.error && <EmptyState icon="psychology" title="Nothing remembered yet" description="Add the facts, procedures and history people keep having to ask about." />}
        <ul aria-label="Memories" className="space-y-2">
          {list.map((m) => (
            <li key={m.id} className="rounded-md border border-border p-3">
              <div className="flex items-start justify-between gap-2">
                <button type="button" className="text-left text-sm font-semibold text-foreground" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>{m.title}</button>
                <span className="flex shrink-0 gap-1"><Badge variant="outline">{KIND_LABEL[m.kind]}</Badge><Badge variant="neutral">{m.scope === 'team' && m.teamName ? m.teamName : SCOPE_LABEL[m.scope]}</Badge></span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{m.body}</p>
              <p className="mt-1 text-xs text-muted-foreground">Written by {m.createdByName}{m.expiresAt ? `, expires ${new Date(m.expiresAt).toLocaleDateString()}` : ''}</p>
              {open === m.id && <Detail entry={m} onChanged={reload} />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<MemoryKind>('explicit');
  const [scope, setScope] = useState<MemoryScope>('private');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await createMemory({ kind, title, body, scope });
      toast('Remembered.');
      onDone();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="space-y-2 rounded-md border border-border p-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><Label htmlFor="new-kind">Kind</Label>
          <select id="new-kind" className={field} value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></div>
        <div><Label htmlFor="new-scope">Who can read it</Label>
          <select id="new-scope" className={field} value={scope} onChange={(e) => setScope(e.target.value as MemoryScope)}>
            <option value="private">{SCOPE_LABEL.private}</option><option value="workspace">{SCOPE_LABEL.workspace} (managers only)</option></select></div>
      </div>
      <div><Label htmlFor="new-title">Title</Label><Input id="new-title" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><Label htmlFor="new-body">What to remember</Label><textarea id="new-body" className={field} rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <Button type="submit" size="sm" disabled={busy || !title.trim() || !body.trim()}>Save memory</Button>
    </form>
  );
}

function Detail({ entry: m, onChanged }: { entry: MemoryEntry; onChanged: () => void }) {
  const [body, setBody] = useState(m.body);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const revisions = Array.isArray(m.revisions) ? m.revisions : [];
  if (!m.canEdit) return <p className="mt-2 text-xs text-muted-foreground">Only the person who wrote this, or a manager, can change it.</p>;
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <div><Label htmlFor={`fix-${m.id}`}>Correct the text</Label><textarea id={`fix-${m.id}`} className={field} rows={3} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <div><Label htmlFor={`note-${m.id}`}>Why it changed</Label><Input id={`note-${m.id}`} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !note.trim() || body === m.body} onClick={() => void run(() => correctMemory(m.id, { body, note }), 'Corrected. The old text is kept in the history.')}>Save correction</Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => void run(() => deleteMemory(m.id), 'Deleted for good.')}>Delete for good</Button>
      </div>
      {revisions.length > 0 && (
        <ul aria-label="History" className="space-y-1">
          {revisions.map((r) => <li key={r.id} className="text-xs text-muted-foreground">{r.changedByName}: {r.note}. Before: “{r.body}”</li>)}
        </ul>
      )}
    </div>
  );
}
