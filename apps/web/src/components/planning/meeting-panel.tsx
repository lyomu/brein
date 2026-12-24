'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Checkbox, cn, Icon, List, ListRow, Page, Section } from '@company-brain/design-system';

import { ActionMenu, Facts, plural, RecordLayout, rows, useAct, usePeople } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { getEvent, RESPONSE_LABEL, type EventDetail } from '@/lib/calendar';
import { shortDate } from '@/lib/dates';
import { actionToTask, addAction, addAgenda, deleteAction, deleteAgenda, listDecisions, makeMeeting, meetingForEvent, patchAgenda, startNotes, type MeetingAction, type MeetingDetail } from '@/lib/planning';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { canEdit as mayEdit, listProjects } from '@/lib/work';

import { DecisionForm, DecisionStatus } from './decision-parts';
import { TranscriptPanel } from './transcript-panel';

/** The meeting of an event: null when the event isn't one, and `loaded` once that is known. */
const useMeeting = (eventId: string) => {
  const m = useData(`meeting-${eventId}`, async () => ({ meeting: await meetingForEvent(eventId).catch((e: { status?: number }) => { if (e.status === 404) return null; throw e; }) }), { meeting: null as MeetingDetail | null });
  const meeting = m.data?.meeting;
  return { data: meeting && Array.isArray(meeting.agenda) ? meeting : null, loaded: !!m.data || !!m.error, error: m.error, reload: m.reload };
};

/** On an event: turn it into a meeting, or see what is on its agenda and open its page. */
export function MeetingSummary({ eventId, canEdit }: { eventId: string; canEdit: boolean }) {
  const m = useMeeting(eventId);
  const act = useAct(m.reload);
  const d = m.data;
  if (!d) return canEdit && m.loaded && !m.error ? <Button variant="outline" size="sm" className="self-start" onClick={() => void act(() => makeMeeting(eventId))}>Make this a meeting</Button> : null;
  return (
    <Section title="Meeting" size="card" className="border-t border-border pt-4" actions={<Button asChild size="sm" variant="outline"><Link href={`/calendar/meetings/${eventId}`}>Open meeting</Link></Button>}>
      <p className="text-sm text-muted-foreground">{plural(d.agenda.length, 'topic')} · {plural(d.actions.length, 'action')} · {plural(d.decisions.length, 'decision')}</p>
      {d.agenda.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{d.agenda.map((a) => <li key={a.id} className={a.done ? 'text-muted-foreground line-through' : 'text-foreground'}>{a.title}</li>)}</ul>}
    </Section>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** One meeting: agenda, notes, decisions, actions that become tasks, and its transcript if everyone agrees. */
export function MeetingPage({ eventId }: { eventId: string }) {
  const me = useMe();
  const m = useMeeting(eventId);
  const ev = useData(`event-${eventId}`, () => getEvent(eventId), null as EventDetail | null);
  const people = usePeople();
  const act = useAct(m.reload);
  const [open, setOpen] = useState<'topic' | 'action' | 'decision' | MeetingAction | null>(null);
  const turning = open !== null && typeof open === 'object';
  const projects = useData(turning ? 'work-projects' : null, () => listProjects(), []);
  const earlier = useData(open === 'decision' ? 'decisions-' : null, () => listDecisions(), []);
  const crumb = <Link href="/calendar/meetings" className="hover:underline">Meetings</Link>;
  const d = m.data;
  if (!d) return <Page title={m.loaded ? 'Meeting' : 'Loading…'} breadcrumb={crumb}>{m.loaded && <p role="alert" className="text-sm text-muted-foreground">{m.error ?? "This event isn't set up as a meeting, or you can't open it."}</p>}</Page>;

  const minutes = d.agenda.reduce((n, a) => n + (a.minutes ?? 0), 0);
  const close = () => setOpen(null);
  const usable = rows(projects.data).filter((p) => mayEdit(p.access));

  return (
    <Page title={d.title} breadcrumb={crumb} description={d.startsAt && `${new Date(d.startsAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(d.startsAt)} to ${time(d.endsAt)}`}>
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts items={[{ label: 'Organiser', value: ev.data?.organizerName }, { label: 'Where', value: ev.data?.roomName || ev.data?.location }, { label: 'Notes', value: d.notesPageId ? <Link href={`/knowledge/wiki/${d.notesPageId}`} className="text-primary hover:underline">Open the notes page</Link> : 'None yet' }]} />
              {!d.notesPageId && d.canEdit && <Button variant="outline" size="sm" onClick={() => void act(() => startNotes(d.id))}>Start notes</Button>}
            </Section>
            {rows(ev.data?.attendees).length > 0 && (
              <Section title="Guests" size="card">
                <ul className="space-y-1 text-sm">{rows(ev.data?.attendees).map((a) => <li key={a.membershipId} className="flex justify-between gap-3"><span className="text-foreground">{a.name}</span><span className="text-muted-foreground">{RESPONSE_LABEL[a.response]}</span></li>)}</ul>
              </Section>
            )}
          </>
        }
      >
        {ev.data?.description && <p className="whitespace-pre-wrap text-sm text-body">{ev.data.description}</p>}
        <Section title="Agenda" description={minutes > 0 ? `${minutes} minutes planned` : undefined} actions={d.canEdit && <Button size="sm" variant="outline" onClick={() => setOpen('topic')}><Icon name="add" size={16} /> Add topic</Button>}>
          {d.agenda.length === 0 && <p className="text-sm text-muted-foreground">No topics yet.</p>}
          {d.agenda.length > 0 && (
            <List>
              {d.agenda.map((a) => (
                <ListRow
                  key={a.id}
                  leading={<Checkbox aria-label={`${a.title} done`} checked={a.done} disabled={!d.canEdit} onCheckedChange={(c) => void act(() => patchAgenda(a.id, { done: c === true }))} />}
                  title={<span className={cn(a.done && 'text-muted-foreground line-through')}>{a.title}</span>}
                  detail={a.ownerName}
                  meta={a.minutes && `${a.minutes} min`}
                  actions={<ActionMenu label={`Actions for ${a.title}`} actions={[{ label: 'Remove', icon: 'delete', hidden: !d.canEdit, onSelect: () => void act(() => deleteAgenda(a.id)) }]} />}
                />
              ))}
            </List>
          )}
        </Section>
        <Section title="Decisions" actions={d.canEdit && <Button size="sm" variant="outline" onClick={() => setOpen('decision')}><Icon name="add" size={16} /> Record decision</Button>}>
          {d.decisions.length === 0 && <p className="text-sm text-muted-foreground">None recorded in this meeting.</p>}
          {d.decisions.length > 0 && <List>{d.decisions.map((x) => <ListRow key={x.id} title={<Link href="/knowledge/decisions" className="hover:underline">{x.title}</Link>} meta={<DecisionStatus status={x.status as 'decided'} />} />)}</List>}
        </Section>
        <Section title="Actions" actions={d.canEdit && <Button size="sm" variant="outline" onClick={() => setOpen('action')}><Icon name="add" size={16} /> Add action</Button>}>
          {d.actions.length === 0 && <p className="text-sm text-muted-foreground">Nothing to follow up yet.</p>}
          {d.actions.length > 0 && (
            <List>
              {d.actions.map((a) => (
                <ListRow
                  key={a.id}
                  title={a.title}
                  detail={[a.assigneeName, a.dueDate && `due ${shortDate(a.dueDate)}`].filter(Boolean).join(' · ') || undefined}
                  meta={a.taskKey ? <Link href={`/work/tasks/${a.taskKey}`} className="text-foreground hover:underline">{a.taskKey}</Link> : a.taskId ? "A task you can't open" : undefined}
                  actions={d.canEdit && (
                    <>
                      {!a.taskId && <Button size="sm" variant="outline" aria-label={`Make a task of ${a.title}`} onClick={() => setOpen(a)}>Make a task</Button>}
                      <ActionMenu label={`Actions for ${a.title}`} actions={[{ label: 'Remove', icon: 'delete', onSelect: () => void act(() => deleteAction(a.id)) }]} />
                    </>
                  )}
                />
              ))}
            </List>
          )}
        </Section>
        <TranscriptPanel meetingId={d.id} meId={me.user.membershipId} />
      </RecordLayout>
      {open === 'topic' && (
        <RecordForm
          title="Add a topic"
          submitLabel="Add topic"
          fields={[{ key: 'title', label: 'Topic', required: true, maxLength: 300 }, { key: 'minutes', label: 'Minutes', type: 'number', min: 1, max: 600, half: true }, { key: 'ownerId', label: 'Led by', type: 'select', half: true, options: [{ value: '', label: 'Nobody in particular' }, ...people.options] }]}
          onSubmit={async (v) => { await addAgenda(d.id, v.title ?? '', v.minutes ? Number(v.minutes) : undefined, v.ownerId || undefined); await m.reload(); }}
          onClose={close}
        />
      )}
      {open === 'action' && (
        <RecordForm
          title="Add an action"
          submitLabel="Add action"
          fields={[{ key: 'title', label: 'What needs doing', required: true, maxLength: 300 }, { key: 'assigneeId', label: 'Who', type: 'select', half: true, options: [{ value: '', label: 'Nobody yet' }, ...people.options] }, { key: 'dueDate', label: 'Due', type: 'date', half: true }]}
          onSubmit={async (v) => { await addAction(d.id, v.title ?? '', v.assigneeId || undefined, v.dueDate || undefined); await m.reload(); }}
          onClose={close}
        />
      )}
      {open === 'decision' && <DecisionForm meetingId={d.id} earlier={rows(earlier.data)} onClose={close} onSaved={m.reload} />}
      {turning && projects.data && (
        <RecordForm
          title="Make a task"
          description={usable.length ? `“${open.title}” keeps its person and due date.` : 'You need a project you can edit. Create one in Work first.'}
          submitLabel="Make task"
          fields={[{ key: 'projectId', label: 'Project', type: 'select', required: true, options: usable.map((p) => ({ value: p.id, label: p.name })) }]}
          onSubmit={async (v) => { await actionToTask(open.id, v.projectId ?? ''); await m.reload(); }}
          onClose={close}
        />
      )}
    </Page>
  );
}
