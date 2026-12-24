'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, DataList, Dropdown, EmptyState, FormRow, Heading, Icon, Page, Section, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger, toast, type DataColumn } from '@company-brain/design-system';

import { ActionMenu, plural, rows, StatusBadge, useAct, useTab, words } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { listForms, myRequests, queue, requestReport, updateRequest, type DeskRequest, type Form, type RequestReport } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { CATEGORIES, FillForm, FormBuilder, hours, PRIORITIES } from './request-forms';

const isOpen = (r: DeskRequest) => r.status === 'open' || r.status === 'in_progress';
const STATUS_FILTER = { key: 'status', label: 'Status', options: ['open', 'in_progress', 'resolved', 'closed'].map((s) => ({ value: s, label: words(s) })), matches: (r: DeskRequest, s: string) => r.status === s };
const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function Priority({ value }: { value: string }) {
  return value === 'urgent' || value === 'high' ? <StatusBadge status={value} /> : <span className="text-muted-foreground">{words(value)}</span>;
}

const title: DataColumn<DeskRequest> = { key: 'title', header: 'Request', className: 'max-w-80', sort: (r) => r.title.toLowerCase(), cell: (r) => <><Link href={`/operations/requests/${r.id}`} className="block truncate font-medium text-foreground hover:underline">{r.title}</Link><span className="block text-xs text-muted-foreground">Sent {shortDate(r.createdAt)}</span></> };
const priority: DataColumn<DeskRequest> = { key: 'priority', header: 'Priority', sort: (r) => RANK[r.priority] ?? 9, cell: (r) => <Priority value={r.priority} /> };
const status: DataColumn<DeskRequest> = { key: 'status', header: 'Status', sort: (r) => r.status, cell: (r) => <StatusBadge status={r.status} /> };
const due: DataColumn<DeskRequest> = { key: 'due', header: 'Answer due', sort: (r) => (isOpen(r) ? (r.dueAt ?? null) : null), cell: (r) => (isOpen(r) && r.dueAt ? <span className={r.overdue ? 'font-medium text-destructive' : undefined}>{shortDate(r.dueAt)}{r.overdue && ', overdue'}</span> : '–') };
const assignee: DataColumn<DeskRequest> = { key: 'assignee', header: 'With', sort: (r) => r.assigneeName ?? null, cell: (r) => r.assigneeName ?? <span className="text-muted-foreground">Nobody yet</span> };

/** Operations → Requests: ask for something, follow it, and (for those who answer) work the queue. */
export function RequestsPage({ tab: initial }: { tab?: string } = {}) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const forms = useData('forms', () => listForms(), []);
  const mine = useData('my-requests', () => myRequests(), []);
  const q = useData('queue', () => queue(), []);
  const work = rows(q.data);
  const handles = manager || work.length > 0;
  const [tab, setTab] = useTab<string>(TABS, initial);
  const [open, setOpen] = useState<{ what: 'fill' | 'build'; form?: Form } | null>(null);
  const act = useAct(q.reload, mine.reload);
  const published = rows(forms.data).filter((f) => f.published);
  const close = () => setOpen(null);
  // A link to a tab this person doesn't have shows the first one.
  const shown = (tab === 'queue' && !handles) || ((tab === 'forms' || tab === 'report') && !manager) ? 'new' : tab;

  return (
    <Page
      title="Requests"
      description="Ask HR, IT and other teams for what you need, and see where it stands."
      actions={shown === 'forms' && <Button size="sm" onClick={() => setOpen({ what: 'build' })}><Icon name="add" size={16} /> New form</Button>}
    >
      <Tabs value={shown} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="new">New request</TabsTrigger>
          <TabsTrigger value="mine">My requests</TabsTrigger>
          {handles && <TabsTrigger value="queue">Queue</TabsTrigger>}
          {manager && <TabsTrigger value="forms">Forms</TabsTrigger>}
          {manager && <TabsTrigger value="report">Report</TabsTrigger>}
        </TabsList>
        <TabsContent value="new">
          {forms.error && <p role="alert" className="text-sm text-destructive">{forms.error}</p>}
          {forms.data && published.length === 0 && <EmptyState icon="support_agent" title="No forms yet" description={manager ? 'Publish a form for each kind of request people can make.' : 'Ask an admin to publish the forms you need.'} cta={manager ? { label: 'Make the first form', onClick: () => { setTab('forms'); setOpen({ what: 'build' }); } } : undefined} />}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {published.map((f) => (
              <li key={f.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3"><Heading as="h2" size="card">{f.name}</Heading><Badge variant="neutral">{CATEGORIES[f.category] ?? f.category}</Badge></div>
                {f.description && <p className="text-sm text-muted-foreground">{f.description}</p>}
                <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                  <span className="text-xs text-muted-foreground">{f.slaHours ? `Answered within ${hours(f.slaHours)}` : ''}</span>
                  <Button size="sm" variant="outline" aria-label={`Fill in ${f.name}`} onClick={() => setOpen({ what: 'fill', form: f })}>Fill in</Button>
                </div>
              </li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="mine">
          {mine.error && <p role="alert" className="text-sm text-destructive">{mine.error}</p>}
          <DataList label="My requests" rows={rows(mine.data)} rowKey={(r) => r.id} search={(r) => `${r.title} ${r.formName}`} filters={[STATUS_FILTER]} columns={[title, status, priority, assignee, due]} empty={mine.data && <EmptyState icon="outbox" title="You haven't sent any requests" description="What you ask for, and where it stands, shows up here." cta={{ label: 'Make a request', onClick: () => setTab('new') }} />} />
        </TabsContent>
        {handles && (
          <TabsContent value="queue">
            {q.error && <p role="alert" className="text-sm text-destructive">{q.error}</p>}
            <DataList
              label="Queue"
              rows={work}
              rowKey={(r) => r.id}
              search={(r) => `${r.title} ${r.formName} ${r.requesterName} ${r.assigneeName ?? ''}`}
              filters={[
                { ...STATUS_FILTER, options: [{ value: 'unfinished', label: 'Not finished' }, ...STATUS_FILTER.options], matches: (r, s) => (s === 'unfinished' ? isOpen(r) : r.status === s) },
                { key: 'priority', label: 'Priority', options: PRIORITIES, matches: (r, p) => r.priority === p },
                { key: 'who', label: 'With', options: [{ value: 'me', label: 'Me' }, { value: 'nobody', label: 'Nobody yet' }], matches: (r, w) => (w === 'me' ? r.assigneeId === me.user.membershipId : !r.assigneeId) },
              ]}
              columns={[
                title,
                { key: 'from', header: 'From', sort: (r) => r.requesterName, cell: (r) => r.requesterName },
                priority,
                status,
                assignee,
                due,
                {
                  key: 'actions',
                  header: '',
                  align: 'right',
                  cell: (r) => isOpen(r) && (
                    <div className="flex justify-end gap-2">
                      {r.status === 'open' && <Button size="sm" variant="outline" aria-label={`Start ${r.title}`} onClick={() => void act(() => updateRequest(r.id, { status: 'in_progress', assigneeId: r.assigneeId ?? me.user.membershipId }))}>Start</Button>}
                      {r.status === 'in_progress' && <Button size="sm" variant="outline" aria-label={`Resolve ${r.title}`} onClick={() => void act(() => updateRequest(r.id, { status: 'resolved' }))}>Resolve</Button>}
                    </div>
                  ),
                },
              ]}
              empty={q.data && <EmptyState icon="inbox" title="The queue is empty" description="Requests people send show up here." />}
            />
          </TabsContent>
        )}
        {manager && (
          <TabsContent value="forms">
            <DataList
              label="Forms"
              rows={rows(forms.data)}
              rowKey={(f) => f.id}
              search={(f) => `${f.name} ${f.description}`}
              columns={[
                { key: 'name', header: 'Form', className: 'max-w-80', sort: (f) => f.name.toLowerCase(), cell: (f) => <><span className="block font-medium text-foreground">{f.name}</span>{f.description && <span className="block truncate text-xs text-muted-foreground">{f.description}</span>}</> },
                { key: 'category', header: 'Category', sort: (f) => f.category, cell: (f) => CATEGORIES[f.category] ?? f.category },
                { key: 'questions', header: 'Questions', align: 'right', cell: (f) => f.fields.length },
                { key: 'sla', header: 'Answer within', sort: (f) => f.slaHours ?? null, cell: (f) => (f.slaHours ? hours(f.slaHours) : '–') },
                { key: 'status', header: 'Status', cell: (f) => <StatusBadge status={f.published ? 'active' : 'draft'} label={f.published ? 'Published' : 'Draft'} /> },
                { key: 'actions', header: '', align: 'right', cell: (f) => <ActionMenu label={`Actions for ${f.name}`} actions={[{ label: 'Edit', icon: 'edit', onSelect: () => setOpen({ what: 'build', form: f }) }]} /> },
              ]}
              empty={forms.data && <EmptyState icon="assignment" title="No forms yet" description="Each form is one kind of request, with its own questions." cta={{ label: 'Make the first form', onClick: () => setOpen({ what: 'build' }) }} />}
            />
          </TabsContent>
        )}
        {manager && <TabsContent value="report"><Report /></TabsContent>}
      </Tabs>
      {open?.what === 'fill' && open.form && <FillForm form={open.form} onClose={close} onSent={() => { toast('Request sent.'); setTab('mine'); void mine.reload(); void q.reload(); }} />}
      {open?.what === 'build' && <FormBuilder form={open.form} onClose={close} onSaved={() => void forms.reload()} />}
    </Page>
  );
}

const TABS = ['new', 'mine', 'queue', 'forms', 'report'] as const;

function Report() {
  const [days, setDays] = useState(30);
  const r = useData(`request-report-${days}`, () => requestReport(days), null as RequestReport | null);
  const d = r.data?.days === days ? r.data : null;
  const lines = (name: string, label: string, list: RequestReport['byForm'], show = (n: string) => n) => (
    <Section title={name}>
      <DataList label={name} rows={list} rowKey={(l) => l.name} columns={[{ key: 'name', header: label, cell: (l) => <span className="font-medium text-foreground">{show(l.name)}</span> }, { key: 'count', header: 'Requests', align: 'right', sort: (l) => l.count, cell: (l) => l.count }]} empty={<p className="text-sm text-muted-foreground">Nothing in this time.</p>} />
    </Section>
  );
  return (
    <div className="space-y-6">
      <FormRow><Dropdown aria-label="Time" className="w-44" value={days} onChange={(v) => setDays(Number(v))} options={[{ value: 7, label: 'Last 7 days' }, { value: 30, label: 'Last 30 days' }, { value: 90, label: 'Last 90 days' }, { value: 365, label: 'Last year' }]} /></FormRow>
      {r.error && <p role="alert" className="text-sm text-destructive">{r.error}</p>}
      {d && (
        <>
          <StatGroup
            stats={[
              { label: 'Sent', value: d.opened, sub: `${d.finished} finished` },
              { label: 'Waiting now', value: d.openNow, sub: d.overdueNow ? `${d.overdueNow} overdue` : 'None overdue' },
              { label: 'Average time to finish', value: d.averageHours == null ? '–' : d.averageHours < 1 ? 'Under an hour' : d.averageHours < 48 ? plural(d.averageHours, 'hour') : plural(Math.round(d.averageHours / 24), 'day') },
              { label: 'Finished on time', value: d.withinDeadlinePercent == null ? '–' : `${d.withinDeadlinePercent}%`, sub: 'Of requests with a deadline' },
            ]}
          />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
            {lines('By form', 'Form', d.byForm)}
            {lines('By priority', 'Priority', d.byPriority, words)}
            {lines('By person answering', 'Person', d.byAssignee)}
          </div>
        </>
      )}
    </div>
  );
}
