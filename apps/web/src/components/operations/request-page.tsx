'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Avatar, AvatarFallback, Badge, Button, cn, Dropdown, Field, Icon, Page, Section, Segmented, Textarea } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { Facts, RecordLayout, rows, useAct, usePeople, words } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { shortDate } from '@/lib/dates';
import { addRequestReply, draftRequestReply, getRequest, listForms, operationsFeatures, requestTimeline, updateRequest, type DeskRequest, type DeskTimelineEntry } from '@/lib/operations';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { slaState } from './ops-parts';
import { PRIORITIES } from './request-forms';
import { Priority, RequestStatus } from './requests-page';

const STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'waiting', label: 'Waiting for reply' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];
const EVENT_ICON: Record<string, string> = { created: 'add_circle', status: 'sync_alt', assignee: 'person', priority: 'flag', escalated: 'priority_high', warned: 'alarm' };

/** One line of the timeline for something that changed, said in words. */
function eventText(e: DeskTimelineEntry) {
  const who = e.authorName ?? 'Company Brain';
  switch (e.kind) {
    case 'created': return `${who} sent the request`;
    case 'status': return e.body === 'waiting' ? `${who} asked the requester for more` : `${who} moved it to ${words(e.body).toLowerCase()}`;
    case 'priority': return `${who} set the priority to ${words(e.body).toLowerCase()}`;
    case 'assignee': return e.body ? `${who} assigned it to ${e.body}` : `${who} took it off everyone`;
    case 'escalated': return 'It passed its deadline and was raised to the team lead';
    case 'warned': return 'Most of its time is gone: the handlers were reminded';
    default: return words(e.kind ?? 'change');
  }
}

/** A deadline with its state: time left, met, over, or paused while the requester owes a reply. */
function Timer({ label, due, created, met, done, paused }: { label: string; due?: string | null; created: string; met?: string | null; done: boolean; paused: boolean }) {
  const s = slaState(due, created, { met, done, paused });
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {s ? <Badge variant={s.tone} dot title={s.title}>{s.label}</Badge> : <span className="text-muted-foreground">{due ? (done ? 'Closed' : '–') : 'No deadline'}</span>}
    </div>
  );
}

/**
 * One request, laid out the way a service desk agent works: the timeline of replies, internal notes and
 * changes in the middle, a composer that says plainly whether the requester will read what is written,
 * and the controls, deadlines, answers and files beside it.
 */
export function RequestPage({ id }: { id: string }) {
  const me = useMe();
  const r = useData(`request-${id}`, () => getRequest(id), null as DeskRequest | null);
  const t = useData(`request-${id}-timeline`, () => requestTimeline(id), []);
  const forms = useData('forms', () => listForms(), []);
  const features = useData('operations-features', () => operationsFeatures(), { ai: false });
  const people = usePeople();
  const act = useAct(r.reload, t.reload);
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [text, setText] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const crumb = <Link href="/operations/requests" className="hover:underline">Requests</Link>;
  const d = r.data;
  if (!d) return <Page title={r.error ? 'Request' : 'Loading…'} breadcrumb={crumb}>{r.error && <p role="alert" className="text-sm text-destructive">{r.error}</p>}</Page>;

  const questions = rows(forms.data).find((f) => f.id === d.formId)?.fields ?? [];
  // Answers in the order they were asked; then any whose question has since been removed.
  const asked = [...questions.filter((f) => f.key in d.data), ...Object.keys(d.data).filter((k) => !questions.some((f) => f.key === k)).map((key) => ({ key, label: words(key), type: 'text' }))];
  const finished = d.status === 'resolved' || d.status === 'closed';
  const requester = d.requesterId === me.user.membershipId;
  const note = d.canHandle && mode === 'note';
  const myId = me.user.membershipId;

  const draft = async () => {
    setDrafting(true);
    setDraftError(null);
    try {
      const out = await draftRequestReply(id);
      setMode('reply');
      setText(out.text);
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : 'The draft could not be written.');
    } finally {
      setDrafting(false);
    }
  };

  return (
    <Page
      title={d.title}
      breadcrumb={crumb}
      description={<span className="flex flex-wrap items-center gap-2">{d.formName} · sent by {d.requesterName} {timeAgo(d.createdAt)}{d.escalated && <Badge variant="danger">Escalated</Badge>}</span>}
      actions={d.canHandle && (
        <div className="flex gap-2">
          {!d.assigneeId && !finished && <Button size="sm" variant="secondary" onClick={() => void act(() => updateRequest(id, { assigneeId: myId, status: d.status === 'open' ? 'in_progress' : d.status }), 'Assigned to you.')}>Assign to me</Button>}
          {finished
            ? <Button size="sm" variant="outline" onClick={() => void act(() => updateRequest(id, { status: 'open' }))}>Open again</Button>
            : <Button size="sm" onClick={() => void act(() => updateRequest(id, { status: 'resolved' }), 'Resolved.')}>Resolve</Button>}
        </div>
      )}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              {d.canHandle ? (
                <div className="space-y-1">
                  <Field id="rq-status" label="Status" layout="row"><Dropdown quiet id="rq-status" value={d.status} options={STATUSES} onChange={(s) => void act(() => updateRequest(id, { status: s }))} /></Field>
                  <Field id="rq-priority" label="Priority" layout="row"><Dropdown quiet id="rq-priority" value={d.priority} options={PRIORITIES} onChange={(p) => void act(() => updateRequest(id, { priority: p }))} /></Field>
                  <Field id="rq-who" label="Assignee" layout="row"><PersonSelect size="sm" id="rq-who" value={d.assigneeId ?? ''} people={people.pickable} noneLabel="Nobody yet" onChange={(p) => void act(() => updateRequest(id, p ? { assigneeId: p } : { unassign: true }))} /></Field>
                </div>
              ) : (
                <Facts items={[{ label: 'Status', value: <RequestStatus status={d.status} requester={requester} /> }, { label: 'Priority', value: <Priority value={d.priority} /> }, { label: 'With', value: d.assigneeName ?? 'Nobody yet' }]} />
              )}
              <Facts items={[{ label: 'Requester', value: d.requesterName }, ...(d.resolvedAt ? [{ label: 'Resolved', value: shortDate(d.resolvedAt) }] : [])]} />
            </Section>
            <Section title="Deadlines" size="card">
              <div className="space-y-2">
                <Timer label="First response" due={d.firstResponseDueAt} created={d.createdAt} met={d.firstRespondedAt} done={finished} paused={false} />
                <Timer label="Resolution" due={d.dueAt} created={d.createdAt} met={d.resolvedAt && d.dueAt ? d.resolvedAt : null} done={finished} paused={d.status === 'waiting'} />
              </div>
              {d.status === 'waiting' && <p className="pt-2 text-xs text-muted-foreground">The clock is stopped until {requester ? 'you reply' : `${d.requesterName} replies`}.</p>}
            </Section>
            <RecordFiles type="request" id={id} canEdit={!finished && (d.canHandle || requester)} />
          </>
        }
      >
        <Section title="What was asked">
          {asked.length === 0 && <p className="text-sm text-muted-foreground">This form has no questions.</p>}
          {asked.length > 0 && <Facts items={asked.map((f) => ({ label: f.label, value: f.type === 'date' ? shortDate(d.data[f.key]) : <span className="whitespace-pre-wrap">{d.data[f.key]}</span> }))} />}
        </Section>
        {requester && d.status === 'waiting' && (
          <p role="status" className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">{d.assigneeName ?? 'The team'} is waiting for your reply. Answering below puts the request back with them.</p>
        )}
        <Section title="Activity">
          {t.error && <p role="alert" className="text-sm text-destructive">{t.error}</p>}
          <ol className="space-y-4" aria-label="Activity">
            {rows(t.data).map((e) => e.type === 'event' ? (
              <li key={e.id} className="flex items-center gap-2 pl-1 text-xs text-muted-foreground">
                <Icon name={EVENT_ICON[e.kind ?? ''] ?? 'history'} size={16} className={e.kind === 'escalated' ? 'text-destructive' : undefined} />
                <span>{eventText(e)}</span>
                <span aria-hidden>·</span>
                <time dateTime={e.at}>{timeAgo(e.at)}</time>
              </li>
            ) : (
              <li key={e.id} className={cn('flex gap-3 rounded-lg p-3 text-sm', e.type === 'note' ? 'bg-warning-subtle' : 'border border-border bg-card')}>
                <Avatar size="md"><AvatarFallback name={e.authorName ?? '?'} /></Avatar>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{e.authorName}</span>
                    {e.type === 'note' && <Badge variant="warning"><Icon name="lock" size={12} /> Internal note</Badge>}
                    <time dateTime={e.at}>{timeAgo(e.at)}</time>
                  </p>
                  <FormattedText text={e.body} className="mt-1" />
                </div>
              </li>
            ))}
          </ol>
          <form
            className={cn('mt-4 space-y-3 rounded-lg border p-3', note ? 'border-warning bg-warning-subtle' : 'border-border bg-card')}
            onSubmit={(ev) => { ev.preventDefault(); void act(async () => { await addRequestReply(id, text, note); setText(''); }, note ? 'Note added.' : 'Reply sent.'); }}
          >
            {d.canHandle && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented label="Who can read this" value={mode} onChange={setMode} options={[{ value: 'reply', label: 'Reply' }, { value: 'note', label: 'Internal note' }]} />
                {features.data?.ai && !requester && <Button type="button" size="sm" variant="ghost" loading={drafting} onClick={() => void draft()}><Icon name="auto_awesome" size={16} /> Draft a reply</Button>}
              </div>
            )}
            <Field id="rq-comment" label={note ? 'Internal note' : d.canHandle && !requester ? `Reply to ${d.requesterName}` : 'Reply'} hint={note ? `Only the people handling this request can read it. ${d.requesterName} can't.` : d.canHandle && !requester ? `${d.requesterName} can read this and is notified.` : undefined}>
              <Textarea id="rq-comment" rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            {draftError && <p role="alert" className="text-sm text-destructive">{draftError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={!text.trim()}>{note ? 'Add note' : 'Send reply'}</Button>
              {d.canHandle && !note && !requester && !finished && d.status !== 'waiting' && (
                <Button type="button" size="sm" variant="secondary" disabled={!text.trim()} onClick={() => void act(async () => { await addRequestReply(id, text, false); setText(''); await updateRequest(id, { status: 'waiting' }); }, 'Reply sent. Waiting for the requester.')}>Send and wait for reply</Button>
              )}
            </div>
          </form>
        </Section>
      </RecordLayout>
    </Page>
  );
}
