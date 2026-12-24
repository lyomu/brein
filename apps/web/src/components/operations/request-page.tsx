'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Dropdown, Field, Page, Section, Textarea } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { Facts, RecordLayout, rows, StatusBadge, useAct, usePeople, words } from '@/components/records/parts';
import { timeAgo } from '@/components/notifications/notification-bell';
import { shortDate } from '@/lib/dates';
import { addRequestComment, getRequest, listForms, requestComments, updateRequest, type DeskRequest } from '@/lib/operations';
import { useData } from '@/lib/use-data';

import { PRIORITIES } from './request-forms';
import { Priority } from './requests-page';

const STATUSES = ['open', 'in_progress', 'resolved', 'closed'].map((s) => ({ value: s, label: words(s) }));

/** One request: what was asked, the conversation about it, and who is dealing with it. */
export function RequestPage({ id }: { id: string }) {
  const r = useData(`request-${id}`, () => getRequest(id), null as DeskRequest | null);
  const c = useData(`request-${id}-comments`, () => requestComments(id), []);
  const forms = useData('forms', () => listForms(), []);
  const people = usePeople();
  const act = useAct(r.reload);
  const say = useAct(c.reload);
  const [text, setText] = useState('');
  const crumb = <Link href="/operations/requests" className="hover:underline">Requests</Link>;
  const d = r.data;
  if (!d) return <Page title={r.error ? 'Request' : 'Loading…'} breadcrumb={crumb}>{r.error && <p role="alert" className="text-sm text-destructive">{r.error}</p>}</Page>;

  const questions = rows(forms.data).find((f) => f.id === d.formId)?.fields ?? [];
  // Answers in the order they were asked; then any whose question has since been removed.
  const asked = [...questions.filter((f) => f.key in d.data), ...Object.keys(d.data).filter((k) => !questions.some((f) => f.key === k)).map((key) => ({ key, label: words(key), type: 'text' }))];
  const finished = d.status === 'resolved' || d.status === 'closed';

  return (
    <Page
      title={d.title}
      breadcrumb={crumb}
      description={`${d.formName}, sent by ${d.requesterName} on ${shortDate(d.createdAt)}`}
      actions={d.canHandle && (finished
        ? <Button size="sm" variant="outline" onClick={() => void act(() => updateRequest(id, { status: 'open' }))}>Open again</Button>
        : <Button size="sm" onClick={() => void act(() => updateRequest(id, { status: 'resolved' }))}>Resolve</Button>)}
    >
      <RecordLayout
        aside={
          <Section title="Details" size="card">
            {d.canHandle ? (
              <div className="space-y-1">
                <Field id="rq-status" label="Status" layout="row"><Dropdown quiet id="rq-status" value={d.status} options={STATUSES} onChange={(s) => void act(() => updateRequest(id, { status: s }))} /></Field>
                <Field id="rq-priority" label="Priority" layout="row"><Dropdown quiet id="rq-priority" value={d.priority} options={PRIORITIES} onChange={(p) => void act(() => updateRequest(id, { priority: p }))} /></Field>
                <Field id="rq-who" label="With" layout="row"><Dropdown quiet id="rq-who" value={d.assigneeId ?? ''} options={[{ value: '', label: 'Nobody yet' }, ...people.options]} onChange={(p) => void act(() => updateRequest(id, p ? { assigneeId: p } : { unassign: true }))} /></Field>
              </div>
            ) : (
              <Facts items={[{ label: 'Status', value: <StatusBadge status={d.status} /> }, { label: 'Priority', value: <Priority value={d.priority} /> }, { label: 'With', value: d.assigneeName ?? 'Nobody yet' }]} />
            )}
            <Facts
              items={[
                ...(d.dueAt ? [{ label: 'Answer due', value: <span className="flex flex-wrap items-center gap-2">{shortDate(d.dueAt)}{d.overdue && <Badge variant="danger">Overdue</Badge>}</span> }] : []),
                ...(d.resolvedAt ? [{ label: 'Finished', value: shortDate(d.resolvedAt) }] : []),
              ]}
            />
          </Section>
        }
      >
        <Section title="What was asked">
          {asked.length === 0 && <p className="text-sm text-muted-foreground">This form has no questions.</p>}
          {asked.length > 0 && <Facts items={asked.map((f) => ({ label: f.label, value: f.type === 'date' ? shortDate(d.data[f.key]) : <span className="whitespace-pre-wrap">{d.data[f.key]}</span> }))} />}
        </Section>
        <Section title="Comments">
          {c.error && <p role="alert" className="text-sm text-destructive">{c.error}</p>}
          {c.data && rows(c.data).length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
          <ol className="space-y-4">
            {rows(c.data).map((x) => (
              <li key={x.id} className="text-sm">
                <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{x.authorName}</span> · <time dateTime={x.createdAt}>{timeAgo(x.createdAt)}</time></p>
                <FormattedText text={x.body} className="mt-1" />
              </li>
            ))}
          </ol>
          <form className="space-y-3 pt-2" onSubmit={(e) => { e.preventDefault(); void say(async () => { await addRequestComment(id, text); setText(''); }); }}>
            <Field id="rq-comment" label="Add a comment" hint={d.canHandle ? `${d.requesterName} can read this.` : undefined}><Textarea id="rq-comment" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <Button type="submit" size="sm" disabled={!text.trim()}>Comment</Button>
          </form>
        </Section>
      </RecordLayout>
    </Page>
  );
}
