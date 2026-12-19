'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addAction, addAgenda, makeMeeting, meetingForEvent, patchAgenda, startNotes, type MeetingDetail } from '@/lib/planning';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { TranscriptPanel } from './transcript-panel';

/** On an event: turn it into a meeting, then agenda, notes (a wiki page), and actions that become tasks. */
export function MeetingPanel({ eventId, canEdit }: { eventId: string; canEdit: boolean }) {
  const me = useMe();
  const m = useData(`meeting-${eventId}`, () => meetingForEvent(eventId).catch(() => null as MeetingDetail | null), null as MeetingDetail | null);
  const [topic, setTopic] = useState('');
  const [action, setAction] = useState('');
  const run = async (p: Promise<unknown>) => {
    try {
      await p;
      void m.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  const d = m.data && Array.isArray(m.data.agenda) ? m.data : null;
  if (!d) {
    return canEdit ? <Button variant="outline" size="sm" onClick={() => void run(makeMeeting(eventId))}>Make this a meeting</Button> : null;
  }
  return (
    <section aria-label="Meeting" className="space-y-2 border-t border-border pt-2">
      <h3 className="text-xs font-semibold text-foreground">Agenda</h3>
      <ul className="text-xs">
        {d.agenda.map((a) => (
          <li key={a.id} className="flex items-center gap-2">
            <input type="checkbox" aria-label={`${a.title} done`} checked={a.done} disabled={!d.canEdit} onChange={(e) => void run(patchAgenda(a.id, { done: e.target.checked }))} />
            <span className={a.done ? 'text-muted-foreground line-through' : 'text-foreground'}>{a.title}</span>
            {a.minutes && <span className="text-muted-foreground">{a.minutes} min</span>}
          </li>
        ))}
      </ul>
      {d.canEdit && (
        <form onSubmit={(e) => { e.preventDefault(); void run(addAgenda(d.id, topic)); setTopic(''); }} className="flex items-end gap-2">
          <div className="flex-1 space-y-1"><Label htmlFor="agenda-topic">Add a topic</Label><Input id="agenda-topic" value={topic} onChange={(e) => setTopic(e.target.value)} /></div>
          <Button type="submit" size="sm" disabled={!topic.trim()}>Add</Button>
        </form>
      )}
      <h3 className="text-xs font-semibold text-foreground">Notes</h3>
      {d.notesPageId ? <a className="text-xs text-primary underline" href={`/knowledge/wiki/${d.notesPageId}`}>Open the notes page</a> : d.canEdit ? <Button variant="outline" size="sm" onClick={() => void run(startNotes(d.id))}>Start notes</Button> : <p className="text-xs text-muted-foreground">No notes yet.</p>}
      <h3 className="text-xs font-semibold text-foreground">Actions</h3>
      <ul className="text-xs">
        {d.actions.map((a) => (
          <li key={a.id} className="text-foreground">{a.title}{a.assigneeName ? ` (${a.assigneeName})` : ''}{a.taskKey ? ` → ${a.taskKey}` : ''}</li>
        ))}
      </ul>
      {d.canEdit && (
        <form onSubmit={(e) => { e.preventDefault(); void run(addAction(d.id, action)); setAction(''); }} className="flex items-end gap-2">
          <div className="flex-1 space-y-1"><Label htmlFor="action-title">Add an action</Label><Input id="action-title" value={action} onChange={(e) => setAction(e.target.value)} /></div>
          <Button type="submit" size="sm" disabled={!action.trim()}>Add</Button>
        </form>
      )}
      <TranscriptPanel meetingId={d.id} meId={me.user.membershipId} />
    </section>
  );
}
