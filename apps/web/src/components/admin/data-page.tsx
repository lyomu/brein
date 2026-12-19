'use client';

import { useEffect, useState } from 'react';
import { Button, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { MY_EXPORT_URL, WORKSPACE_EXPORT_URL, eraseMember, getPeople, getPolicy, runRetention, savePolicy } from '@/lib/governance';
import { useData } from '@/lib/use-data';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const toNum = (v: string) => (v.trim() === '' ? null : Number(v));

/** Administration → Data and privacy: how long things are kept, exports, and erasing a former member (ADR 0033). */
export function DataPage() {
  const policy = useData('gov-policy', () => getPolicy(), null);
  const people = useData('gov-people', () => getPeople(), []);
  const [transcript, setTranscript] = useState('90');
  const [chat, setChat] = useState('');
  const [notes, setNotes] = useState('');
  const [ai, setAi] = useState('');
  const [who, setWho] = useState('');
  const p = policy.data;
  useEffect(() => {
    if (!p) return;
    setTranscript(String(p.transcriptDays)); setChat(p.chatDays?.toString() ?? ''); setNotes(p.notificationDays?.toString() ?? ''); setAi(p.aiHistoryDays?.toString() ?? '');
  }, [p]);
  const list = Array.isArray(people.data) ? people.data : [];

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast(done); void policy.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Data and privacy</h1></header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        <section aria-label="Retention" className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">How long things are kept</h2>
          <p className="text-muted-foreground">Old items are deleted automatically, every six hours. Leave a box empty to keep that kind for ever. The audit log is never trimmed. Only an owner can change this.</p>
          {!p && <p className="text-muted-foreground">Only managers can see these settings.</p>}
          {p && (
            <div className="grid gap-2 md:grid-cols-4">
              <div><Label htmlFor="ret-t">Meeting transcripts (days)</Label><input id="ret-t" type="number" className={field} value={transcript} onChange={(e) => setTranscript(e.target.value)} /></div>
              <div><Label htmlFor="ret-c">Chat messages (days)</Label><input id="ret-c" type="number" className={field} value={chat} onChange={(e) => setChat(e.target.value)} /></div>
              <div><Label htmlFor="ret-n">Notifications (days)</Label><input id="ret-n" type="number" className={field} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
              <div><Label htmlFor="ret-a">Assistant conversations (days)</Label><input id="ret-a" type="number" className={field} value={ai} onChange={(e) => setAi(e.target.value)} /></div>
            </div>
          )}
          {p && (
            <div className="flex gap-1">
              <Button size="sm" onClick={() => void run(() => savePolicy({ transcriptDays: Number(transcript), chatDays: toNum(chat), notificationDays: toNum(notes), aiHistoryDays: toNum(ai) }), 'Retention saved.')}>Save</Button>
              <Button size="sm" variant="outline" onClick={() => void run(runRetention, 'Old items removed.')}>Delete old items now</Button>
            </div>
          )}
          {p && <p className="text-muted-foreground">Data region: {p.dataRegion || 'not set for this installation'}. Where data lives is decided by where the installation runs.</p>}
        </section>
        <section aria-label="Exports" className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">Exports</h2>
          <p className="text-muted-foreground">The workspace export (owners only) holds shared company records. It leaves out private messages and pages, personal AI history, HR reviews and every secret. Your own export has everything you wrote or were sent.</p>
          <div className="flex gap-1">
            <a className="inline-flex h-8 items-center rounded border border-border px-3 text-xs font-medium text-foreground" href={WORKSPACE_EXPORT_URL} download>Download the workspace export</a>
            <a className="inline-flex h-8 items-center rounded border border-border px-3 text-xs font-medium text-foreground" href={MY_EXPORT_URL} download="my-data.json">Download my data</a>
          </div>
        </section>
        <section aria-label="Erase a member" className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">Erase a former member&apos;s personal traces</h2>
          <p className="text-muted-foreground">Deactivates them, deletes their private history, and blanks their chat messages. Work they created stays with the company. This cannot be undone.</p>
          <div className="flex items-end gap-2">
            <div className="grow"><Label htmlFor="erase-who">Person</Label>
              <select id="erase-who" className={field} value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">Choose…</option>
                {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select></div>
            <Button size="sm" variant="danger" disabled={!who} onClick={() => void run(() => eraseMember(who), 'Their personal traces were erased.')}>Erase</Button>
          </div>
        </section>
      </div>
    </div>
  );
}
