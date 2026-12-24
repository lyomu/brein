'use client';

import { useState } from 'react';
import { Button, Field, Section, Textarea, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addAudio, addTranscript, deleteTranscript, getTranscript, setConsent, summariseTranscript, type TranscriptState } from '@/lib/integrations';
import { useData } from '@/lib/use-data';

const LABEL = { granted: 'Agreed', declined: 'Said no', pending: 'Not answered' } as const;

/** Transcript and summary for a meeting, only with every attendee's consent. */
export function TranscriptPanel({ meetingId, meId }: { meetingId: string; meId: string }) {
  const t = useData(`transcript-${meetingId}`, () => getTranscript(meetingId).catch(() => null as TranscriptState | null), null as TranscriptState | null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const d = t.data && Array.isArray(t.data.consents) ? t.data : null;
  if (!d || !d.isAttendee) return null;
  const mine = d.consents.find((c) => c.membershipId === meId);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      void t.reload();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Transcript" description="A transcript is kept only if everyone invited agrees. If anyone changes their mind, it is deleted.">
      <ul className="space-y-1 text-sm">
        {d.consents.map((c) => <li key={c.membershipId} className="text-foreground">{c.name}: <span className="text-muted-foreground">{LABEL[c.status]}</span></li>)}
      </ul>
      <div className="flex gap-2">
        {mine?.status !== 'granted' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => setConsent(meetingId, true))}>I agree</Button>}
        {mine?.status !== 'declined' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => setConsent(meetingId, false))}>{mine?.status === 'granted' ? 'Withdraw my consent' : 'I do not agree'}</Button>}
      </div>
      {d.canRecord && d.allGranted && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => addTranscript(meetingId, text)); setText(''); }} className="space-y-3">
          <Field id={`tr-${meetingId}`} label="Paste the transcript"><Textarea id={`tr-${meetingId}`} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>Save transcript</Button>
        </form>
      )}
      {d.canRecord && d.allGranted && (
        <Field id={`au-${meetingId}`} label="Or upload the recording" hint="The recording is turned into text and then thrown away. Only the text is kept, and only for 90 days.">
          <input id={`au-${meetingId}`} type="file" accept="audio/*,video/mp4,video/webm" disabled={busy} className="block w-full text-sm"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(() => addAudio(meetingId, f)); e.target.value = ''; }} />
        </Field>
      )}
      {d.hasTranscript && (
        <div className="space-y-3">
          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-foreground">{d.text}</pre>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => summariseTranscript(meetingId))}>{d.summary ? 'Summarise again' : 'Summarise'}</Button>
            {d.canRecord && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => deleteTranscript(meetingId))}>Delete transcript</Button>}
          </div>
          {d.summary && <p className="whitespace-pre-wrap text-sm text-foreground">{d.summary}</p>}
        </div>
      )}
    </Section>
  );
}
