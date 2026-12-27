'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button, cn, DataList, Dropdown, EmptyState, FormRow, Heading, Icon, Input, Page, Section, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger, toast, type DataColumn } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { ActionMenu, plural, rows, StatusBadge, useAct, usePeople, words } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { filteredQueue, listForms, myRequests, queueCounts, requestReport, updateRequest, type DeskQueueCounts, type DeskRequest, type Form, type QueueFilter, type QueueView, type RequestReport } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { SlaChip, useUrlTab, writeQuery } from './ops-parts';
import { CATEGORIES, FillForm, FormBuilder, hours, PRIORITIES } from './request-forms';

const isOpen = (r: DeskRequest) => r.status === 'open' || r.status === 'in_progress' || r.status === 'waiting';
const STATUS_FILTER = { key: 'status', label: 'Status', options: ['open', 'in_progress', 'waiting', 'resolved', 'closed'].map((s) => ({ value: s, label: s === 'waiting' ? 'Waiting for reply' : words(s) })), matches: (r: DeskRequest, s: string) => r.status === s };
const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function Priority({ value }: { value: string }) {
  return value === 'urgent' || value === 'high' ? <StatusBadge status={value} /> : <span className="text-muted-foreground">{words(value)}</span>;
}

/** A request's status, with "waiting" said the way each side reads it. */
export function RequestStatus({ status, requester = false }: { status: string; requester?: boolean }) {
  if (status === 'waiting') return <StatusBadge status="waiting" label={requester ? 'Waiting for you' : 'Waiting for reply'} />;
  return <StatusBadge status={status} />;
}

const title: DataColumn<DeskRequest> = { key: 'title', header: 'Request', className: 'max-w-80', sort: (r) => r.title.toLowerCase(), cell: (r) => <><Link href={`/operations/requests/${r.id}`} className="block truncate font-medium text-foreground hover:underline">{r.title}</Link><span className="block truncate text-xs text-muted-foreground">{r.formName} · sent {shortDate(r.createdAt)}</span></> };
const priority: DataColumn<DeskRequest> = { key: 'priority', header: 'Priority', sort: (r) => RANK[r.priority] ?? 9, cell: (r) => <Priority value={r.priority} /> };
const sla: DataColumn<DeskRequest> = { key: 'sla', header: 'Time to resolve', sort: (r) => (isOpen(r) ? (r.dueAt ?? null) : null), cell: (r) => <SlaChip r={r} /> };
const assignee: DataColumn<DeskRequest> = { key: 'assignee', header: 'With', sort: (r) => r.assigneeName ?? null, cell: (r) => r.assigneeName ?? <span className="text-muted-foreground">Nobody yet</span> };

const TABS = ['new', 'mine', 'queue', 'forms', 'report'] as const;
const VIEWS: { id: QueueView; label: string; icon: string; count?: keyof DeskQueueCounts }[] = [
  { id: 'mine', label: 'Assigned to me', icon: 'person', count: 'mine' },
  { id: 'unassigned', label: 'Not picked up', icon: 'person_off', count: 'unassigned' },
  { id: 'open', label: 'All open', icon: 'inbox', count: 'open' },
  { id: 'overdue', label: 'Past deadline', icon: 'alarm', count: 'overdue' },
  { id: 'done', label: 'Resolved', icon: 'task_alt', count: 'done' },
  { id: 'all', label: 'Everything', icon: 'list' },
];

export interface RequestsQuery { tab?: string; view?: string; q?: string; formId?: string; priority?: string; assigneeId?: string }

/**
 * Operations → Requests. People pick a form and follow what they asked for; those who answer work the
 * queue: views down the side (with counts), filters kept in the address, and each request's deadline as a
 * chip that turns amber near the end, red when it passes and grey while the requester owes a reply.
 */
export function RequestsPage({ query = {} }: { query?: RequestsQuery } = {}) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const forms = useData('forms', () => listForms(), []);
  const mine = useData('my-requests', () => myRequests(), []);
  const counts = useData('queue-counts', () => queueCounts(), null as DeskQueueCounts | null);
  const c = counts.data;
  const handles = manager || (c != null && c.open + c.done > 0);
  const [tab, setTab] = useUrlTab<string>(TABS, query.tab);
  const [open, setOpen] = useState<{ what: 'fill' | 'build'; form?: Form } | null>(null);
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
          {handles && <TabsTrigger value="queue">Queue{c && c.mine + c.unassigned > 0 ? ` (${c.mine + c.unassigned})` : ''}</TabsTrigger>}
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
          <DataList
            label="My requests"
            rows={rows(mine.data)}
            rowKey={(r) => r.id}
            search={(r) => `${r.title} ${r.formName}`}
            filters={[STATUS_FILTER]}
            columns={[title, { key: 'status', header: 'Status', sort: (r) => r.status, cell: (r) => <RequestStatus status={r.status} requester /> }, assignee, sla]}
            empty={mine.data && <EmptyState icon="outbox" title="You haven't sent any requests" description="What you ask for, and where it stands, shows up here." cta={{ label: 'Make a request', onClick: () => setTab('new') }} />}
          />
        </TabsContent>
        {handles && <TabsContent value="queue"><Queue query={query} counts={c} onChange={() => void counts.reload()} /></TabsContent>}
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
      {open?.what === 'fill' && open.form && <FillForm form={open.form} onClose={close} onSent={() => { toast('Request sent.'); setTab('mine'); void mine.reload(); void counts.reload(); }} />}
      {open?.what === 'build' && <FormBuilder form={open.form} onClose={close} onSaved={() => void forms.reload()} />}
    </Page>
  );
}

/** The handler's queue: a view, then form, priority and assignee filters and a search, all in the address. */
function Queue({ query, counts, onChange }: { query: RequestsQuery; counts: DeskQueueCounts | null; onChange: () => void }) {
  const me = useMe();
  const people = usePeople();
  const forms = useData('forms', () => listForms(), []);
  const [f, setF] = useState<QueueFilter>(() => ({
    view: (VIEWS.find((v) => v.id === query.view)?.id ?? 'mine'),
    q: query.q ?? '',
    formId: query.formId ?? '',
    priority: query.priority ?? '',
    assigneeId: query.assigneeId ?? '',
  }));
  const [typed, setTyped] = useState(f.q ?? '');
  // Search runs a moment after typing stops, so each key doesn't send a request.
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === typed ? x : { ...x, q: typed })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  useEffect(() => writeQuery({ view: f.view, q: f.q, formId: f.formId, priority: f.priority, assigneeId: f.assigneeId }), [f]);

  const key = `queue-${f.view}-${f.q}-${f.formId}-${f.priority}-${f.assigneeId}`;
  const list = useData(key, () => filteredQueue(f), []);
  const act = useAct(list.reload, async () => onChange());
  const set = (patch: Partial<QueueFilter>) => setF((x) => ({ ...x, ...patch }));
  const filtered = Boolean(f.q || f.formId || f.priority || f.assigneeId);
  const view = VIEWS.find((v) => v.id === f.view) ?? VIEWS[0]!;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Queue views">
        <ul className="flex gap-1 overflow-x-auto md:flex-col">
          {VIEWS.map((v) => {
            const n = v.count && counts ? counts[v.count] : null;
            const on = v.id === f.view;
            return (
              <li key={v.id}>
                <button
                  type="button"
                  aria-current={on ? 'page' : undefined}
                  onClick={() => set({ view: v.id })}
                  className={cn('flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring', on ? 'bg-secondary font-medium text-foreground' : 'text-body hover:bg-secondary/60 hover:text-foreground')}
                >
                  <Icon name={v.icon} size={18} className={v.id === 'overdue' && n ? 'text-destructive' : 'text-muted-foreground'} />
                  <span className="flex-1">{v.label}</span>
                  {n != null && n > 0 && <span className={cn('tabular-nums text-xs', v.id === 'overdue' ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{n}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input type="search" aria-label="Search requests" placeholder="Search title, form or person" className="w-full sm:w-64" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <Dropdown aria-label="Form" className="w-44" value={f.formId ?? ''} onChange={(v) => set({ formId: v })} options={[{ value: '', label: 'Any form' }, ...rows(forms.data).map((x) => ({ value: x.id, label: x.name }))]} />
          <Dropdown aria-label="Priority" className="w-36" value={f.priority ?? ''} onChange={(v) => set({ priority: v })} options={[{ value: '', label: 'Any priority' }, ...PRIORITIES]} />
          {f.view !== 'mine' && f.view !== 'unassigned' && <PersonSelect aria-label="Assignee" className="w-44" value={f.assigneeId ?? ''} onChange={(v) => set({ assigneeId: v })} people={people.pickable} noneLabel="Anyone" />}
          {filtered && <Button size="sm" variant="ghost" onClick={() => { setTyped(''); set({ q: '', formId: '', priority: '', assigneeId: '' }); }}>Clear filters</Button>}
        </div>
        {list.error && <p role="alert" className="text-sm text-destructive">{list.error}</p>}
        <DataList
          label={view.label}
          rows={rows(list.data)}
          rowKey={(r) => r.id}
          initialSort={f.view === 'done' ? undefined : { key: 'sla' }}
          columns={[
            title,
            { key: 'from', header: 'From', sort: (r) => r.requesterName, cell: (r) => r.requesterName },
            priority,
            { key: 'status', header: 'Status', sort: (r) => r.status, cell: (r) => <RequestStatus status={r.status} /> },
            assignee,
            sla,
            {
              key: 'actions',
              header: '',
              align: 'right',
              cell: (r) => isOpen(r) && (
                <div className="flex justify-end gap-2">
                  {!r.assigneeId && <Button size="sm" variant="outline" aria-label={`Take ${r.title}`} onClick={() => void act(() => updateRequest(r.id, { status: r.status === 'open' ? 'in_progress' : r.status, assigneeId: me.user.membershipId }), 'Assigned to you.')}>Take</Button>}
                  {r.assigneeId && r.status === 'open' && <Button size="sm" variant="outline" aria-label={`Start ${r.title}`} onClick={() => void act(() => updateRequest(r.id, { status: 'in_progress' }))}>Start</Button>}
                  {r.status !== 'open' && <Button size="sm" variant="outline" aria-label={`Resolve ${r.title}`} onClick={() => void act(() => updateRequest(r.id, { status: 'resolved' }), 'Resolved.')}>Resolve</Button>}
                </div>
              ),
            },
          ]}
          empty={list.data && (filtered
            ? <EmptyState icon="filter_alt_off" title="Nothing matches" description="Try another view, or clear the filters." />
            : <EmptyState icon="inbox" title={f.view === 'mine' ? 'Nothing is assigned to you' : f.view === 'overdue' ? 'Nothing is past its deadline' : 'The queue is empty'} description={f.view === 'mine' ? 'Take a request from "Not picked up" to start on it.' : 'Requests people send show up here.'} />)}
        />
      </div>
    </div>
  );
}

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
