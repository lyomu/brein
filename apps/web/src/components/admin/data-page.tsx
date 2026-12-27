'use client';

import { useEffect, useState } from 'react';
import { Button, Card, Field, Heading, Icon, Input, Page, toast } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { errorMessage } from '@/lib/api';
import { MY_EXPORT_URL, WORKSPACE_EXPORT_URL, eraseMember, getPeople, getPolicy, runRetention, savePolicy } from '@/lib/governance';
import { useData } from '@/lib/use-data';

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
  const [removed, setRemoved] = useState<{ at: Date; counts: Record<string, number> } | null>(null);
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
    <Page title="Data and privacy" description="How long things are kept, what can be exported, and erasing a former member.">
        {p && (
          <div role="note" className="flex items-start gap-2 rounded-lg border border-info/40 bg-info-subtle p-3 text-sm text-info-subtle-foreground">
            <Icon name="info" className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong className="font-medium">Data region: {p.dataRegion || 'not set'}.</strong>{' '}
              {p.installRegion ? `This installation runs in ${p.installRegion}. ` : ''}Where data lives is decided by where the installation runs; this workspace cannot move it.
            </span>
          </div>
        )}
        <Card><section aria-label="Retention" className="space-y-3">
          <Heading size="section">How long things are kept</Heading>
          <p className="text-muted-foreground">Old items are deleted automatically, every six hours. Leave a box empty to keep that kind for ever. The audit log is never trimmed. Only an owner can change this.</p>
          {!p && <p className="text-muted-foreground">Only managers can see these settings.</p>}
          {p && (
            <div className="grid gap-4 md:grid-cols-4">
              <Field id="ret-t" label="Meeting transcripts (days)"><Input id="ret-t" type="number" value={transcript} onChange={(e) => setTranscript(e.target.value)} /></Field>
              <Field id="ret-c" label="Chat messages (days)"><Input id="ret-c" type="number" value={chat} onChange={(e) => setChat(e.target.value)} /></Field>
              <Field id="ret-n" label="Notifications (days)"><Input id="ret-n" type="number" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <Field id="ret-a" label="Assistant conversations (days)"><Input id="ret-a" type="number" value={ai} onChange={(e) => setAi(e.target.value)} /></Field>
            </div>
          )}
          {p && (
            <div className="flex gap-1">
              <Button size="sm" onClick={() => void run(() => savePolicy({ transcriptDays: Number(transcript), chatDays: toNum(chat), notificationDays: toNum(notes), aiHistoryDays: toNum(ai) }), 'Retention saved.')}>Save</Button>
              <Button size="sm" variant="outline" onClick={() => void run(async () => setRemoved({ at: new Date(), counts: (await runRetention()) ?? {} }), 'Old items removed.')}>Delete old items now</Button>
            </div>
          )}
          {p && (
            <p className="text-xs text-muted-foreground">
              {removed
                ? `Clean-up ran at ${removed.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${Object.values(removed.counts).reduce((a, b) => a + b, 0)} old items removed${Object.entries(removed.counts).filter(([, n]) => n > 0).map(([k, n]) => ` · ${n} ${k}`).join('')}.`
                : 'The clean-up runs by itself every six hours.'}
            </p>
          )}
        </section></Card>
        <Card><section aria-label="Exports" className="space-y-3">
          <Heading size="section">Exports</Heading>
          <p className="text-muted-foreground">The workspace export (owners only) holds shared company records. It leaves out private messages and pages, personal AI history, HR reviews and every secret. Your own export has everything you wrote or were sent.</p>
          <div className="flex gap-1">
            <a className="inline-flex h-8 items-center rounded border border-border px-3 text-sm font-medium text-foreground" href={WORKSPACE_EXPORT_URL} download>Download the workspace export</a>
            <a className="inline-flex h-8 items-center rounded border border-border px-3 text-sm font-medium text-foreground" href={MY_EXPORT_URL} download="my-data.json">Download my data</a>
          </div>
        </section></Card>
        <Card><section aria-label="Erase a member" className="space-y-4">
          <Heading size="section">Erase a former member&apos;s personal traces</Heading>
          <p className="text-muted-foreground">Deactivates them, deletes their private history, and blanks their chat messages. Work they created stays with the company. This cannot be undone.</p>
          <div className="flex items-end gap-4">
            <Field id="erase-who" label="Person" className="grow">
              <PersonSelect id="erase-who" value={who} onChange={setWho} people={list.map((m) => ({ membershipId: m.id, name: m.name }))} /></Field>
            <Button size="sm" variant="danger" disabled={!who} onClick={() => void run(() => eraseMember(who), 'Their personal traces were erased.')}>Erase</Button>
          </div>
        </section></Card>
      </Page>
  );
}
