'use client';

import { useState } from 'react';
import { Badge, Button, Checkbox, cn, DataList, EmptyState, Heading, Icon, List, ListRow, Page, Section, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { PersonAvatar } from '@/components/people/person-avatar';
import { ActionMenu, plural, rows, StatusBadge, useAct, usePeople, useTab, words } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { dateRange, shortDate } from '@/lib/dates';
import {
  addItem,
  balances,
  cancelLeave,
  closeCycle,
  cycles,
  decideLeave,
  deleteItem,
  leaveRequests,
  leaveTypes,
  oneOnOnes,
  processes,
  requestLeave,
  reviews,
  saveLeaveType,
  scheduleOneOnOne,
  startCycle,
  startProcess,
  submitReview,
  tickItem,
  updateOneOnOne,
  type Cycle,
  type Leave,
  type LeaveType,
  type LifecycleProcess,
  type OneOnOne,
  type Review,
} from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const TABS = ['onboarding', 'leave', 'reviews', 'one-to-ones'] as const;
const today = () => new Date().toLocaleDateString('en-CA');
const NEW = <Icon name="add" size={16} />;

/** Operations → People: joining and leaving, time off, reviews and one-to-ones. */
export function PeopleOpsPage({ tab: initial }: { tab?: string } = {}) {
  const [tab, setTab] = useTab(TABS, initial);
  return (
    <Page title="People operations" description="Joining and leaving, time off, reviews and one-to-ones.">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="onboarding">Onboarding and offboarding</TabsTrigger>
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="reviews">Reviews</TabsTrigger>
          <TabsTrigger value="one-to-ones">One-to-ones</TabsTrigger>
        </TabsList>
        <TabsContent value="onboarding"><Checklists /></TabsContent>
        <TabsContent value="leave"><LeaveTab /></TabsContent>
        <TabsContent value="reviews"><Reviews /></TabsContent>
        <TabsContent value="one-to-ones"><OneToOnes /></TabsContent>
      </Tabs>
    </Page>
  );
}

// ---- Onboarding and offboarding

function Checklists() {
  const manager = can(useMe(), 'org.manage');
  const p = useData('lifecycle', () => processes(), []);
  const people = usePeople();
  const [starting, setStarting] = useState(false);
  // What is left to do comes first; the newest first within that.
  const all = [...rows(p.data)].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.startDate.localeCompare(a.startDate));
  return (
    <Section title="Checklists" actions={manager && all.length > 0 && <Button size="sm" onClick={() => setStarting(true)}>{NEW} Start a checklist</Button>}>
      {p.error && <p role="alert" className="text-sm text-destructive">{p.error}</p>}
      {p.data && all.length === 0 && <EmptyState icon="badge" title="Nobody is joining or leaving" description={manager ? 'Start a checklist and each step goes to the right person.' : 'Steps for you show up here.'} cta={manager ? { label: 'Start a checklist', onClick: () => setStarting(true) } : undefined} />}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
        {all.map((x) => <Checklist key={x.id} process={x} reload={p.reload} manager={manager} />)}
      </div>
      {starting && (
        <RecordForm
          title="Start a checklist"
          description="The usual steps are added and handed out; you can add your own after."
          submitLabel="Start"
          initial={{ kind: 'onboarding', startDate: today() }}
          fields={[
            { key: 'kind', label: 'What is happening', type: 'select', required: true, options: [{ value: 'onboarding', label: 'Someone is joining' }, { value: 'offboarding', label: 'Someone is leaving' }] },
            { key: 'personId', label: 'Person', type: 'select', required: true, options: people.options },
            { key: 'startDate', label: 'Date', type: 'date', required: true },
          ]}
          onSubmit={async (v) => { await startProcess(v); await p.reload(); }}
          onClose={() => setStarting(false)}
        />
      )}
    </Section>
  );
}

function Checklist({ process: p, reload, manager }: { process: LifecycleProcess; reload: () => Promise<void>; manager: boolean }) {
  const me = useMe();
  const people = usePeople();
  const act = useAct(reload);
  const [open, setOpen] = useState(p.status !== 'done');
  const [adding, setAdding] = useState(false);
  const done = p.items.filter((i) => i.done).length;
  const verb = p.kind === 'onboarding' ? 'Joining' : 'Leaving';
  return (
    <section aria-label={`${verb}: ${p.personName}`} className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <PersonAvatar membershipId={p.personId} name={p.personName} />
        <div className="min-w-0 flex-1">
          <Heading size="card">{p.personName}</Heading>
          <p className="text-xs text-muted-foreground">{verb} {shortDate(p.startDate)} · {done} of {p.items.length} done</p>
        </div>
        {p.status === 'done' && <Badge variant="success" dot>Finished</Badge>}
        <Button size="icon-sm" variant="ghost" aria-expanded={open} aria-label={`Steps for ${p.personName}`} onClick={() => setOpen(!open)}><Icon name={open ? 'expand_less' : 'expand_more'} size={18} /></Button>
      </div>
      <div aria-hidden="true" className="h-1 bg-secondary"><div className="h-full bg-primary" style={{ width: `${p.items.length ? (done / p.items.length) * 100 : 0}%` }} /></div>
      {open && (
        <>
          <ul className="divide-y divide-border">
            {p.items.map((i) => {
              const allowed = manager || i.assigneeId === me.user.membershipId;
              const late = !i.done && !!i.dueDate && i.dueDate < today();
              return (
                <li key={i.id} className="flex items-center gap-1 pr-2">
                  <label className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-sm', allowed && 'cursor-pointer hover:bg-secondary')}>
                    <Checkbox aria-label={`${i.title} for ${p.personName}`} checked={i.done} disabled={!allowed} onCheckedChange={(c) => void act(() => tickItem(i.id, c === true))} />
                    <span className={cn('min-w-0 flex-1', i.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{i.title}</span>
                    <span className="shrink-0 text-right text-xs text-muted-foreground">
                      <span className="block">{i.assigneeName ?? 'Nobody'}</span>
                      {i.dueDate && !i.done && <span className={cn('block', late && 'font-medium text-destructive')}>{late ? 'Overdue' : 'Due'} {shortDate(i.dueDate)}</span>}
                    </span>
                  </label>
                  <ActionMenu label={`Actions for ${i.title}`} actions={[{ label: 'Remove', icon: 'delete', hidden: !manager, onSelect: () => { if (window.confirm(`Remove “${i.title}”?`)) void act(() => deleteItem(i.id)); } }]} />
                </li>
              );
            })}
          </ul>
          {manager && <div className="border-t border-border px-2 py-2"><Button size="sm" variant="ghost" onClick={() => setAdding(true)}>{NEW} Add step</Button></div>}
        </>
      )}
      {adding && (
        <RecordForm
          title={`Add a step for ${p.personName}`}
          submitLabel="Add step"
          fields={[
            { key: 'title', label: 'What needs doing', required: true, maxLength: 200 },
            { key: 'assigneeId', label: 'Who does it', type: 'select', half: true, options: [{ value: '', label: 'Nobody yet' }, ...people.options] },
            { key: 'dueDate', label: 'Due', type: 'date', half: true },
          ]}
          onSubmit={async (v) => { await addItem(p.id, { title: v.title, assigneeId: v.assigneeId || null, dueDate: v.dueDate || null }); await reload(); }}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
}

// ---- Leave

const LEAVE_STATUS: Record<string, string> = { pending: 'Waiting', rejected: 'Declined' };

function LeaveTab() {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const types = useData('leave-types', () => leaveTypes(), []);
  const bal = useData('balances', () => balances(), []);
  const leave = useData('leave', () => leaveRequests(), []);
  const act = useAct(leave.reload, bal.reload);
  const [open, setOpen] = useState<{ what: 'ask' | 'decide' | 'type'; leave?: Leave; approve?: boolean; type?: LeaveType } | null>(null);
  const close = () => setOpen(null);
  const kinds = rows(types.data);
  // Waiting ones first, then the latest.
  const all = [...rows(leave.data)].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.from.localeCompare(a.from));
  const left = (id: string) => rows(bal.data).find((b) => b.typeId === id)?.remaining;
  const l = open?.leave;
  const ask = kinds.length > 0 && <Button size="sm" onClick={() => setOpen({ what: 'ask' })}>{NEW} Ask for leave</Button>;

  return (
    <div className="space-y-8">
      <Section title={`Your days in ${new Date().getFullYear()}`} actions={ask}>
        {bal.data && rows(bal.data).length === 0 && <p className="text-sm text-muted-foreground">{manager ? 'Add the kinds of leave people can take, below.' : 'No kinds of leave are set up yet. Ask an admin.'}</p>}
        <StatGroup stats={rows(bal.data).map((b) => ({ label: b.type, value: `${b.remaining} left`, sub: `${b.used} of ${plural(b.allowed, 'day')} used` }))} />
      </Section>
      <Section title="Requests">
        {leave.error && <p role="alert" className="text-sm text-destructive">{leave.error}</p>}
        {leave.data && all.length === 0 && <p className="text-sm text-muted-foreground">No leave has been asked for.</p>}
        {all.length > 0 && (
          <List>
            {all.map((x) => (
              <ListRow
                key={x.id}
                leading={<PersonAvatar membershipId={x.personId} name={x.personName} />}
                title={x.personName}
                detail={<>{x.type}, {dateRange(x.from, x.to)} ({plural(x.days, 'day')}){x.reason && ` · ${x.reason}`}{x.decisionNote && ` · ${x.approverName ?? 'Note'}: ${x.decisionNote}`}</>}
                meta={<StatusBadge status={x.status} label={LEAVE_STATUS[x.status]} />}
                actions={
                  <>
                    {x.canDecide && <Button size="sm" aria-label={`Approve leave for ${x.personName}`} onClick={() => setOpen({ what: 'decide', leave: x, approve: true })}>Approve</Button>}
                    {x.canDecide && <Button size="sm" variant="outline" aria-label={`Decline leave for ${x.personName}`} onClick={() => setOpen({ what: 'decide', leave: x, approve: false })}>Decline</Button>}
                    {x.personId === me.user.membershipId && (x.status === 'pending' || (x.status === 'approved' && x.from > today())) && (
                      <Button size="sm" variant="ghost" aria-label={`Cancel leave ${dateRange(x.from, x.to)}`} onClick={() => { if (window.confirm('Cancel this leave?')) void act(() => cancelLeave(x.id)); }}>Cancel</Button>
                    )}
                  </>
                }
              />
            ))}
          </List>
        )}
      </Section>
      {manager && (
        <Section title="Kinds of leave" actions={<Button size="sm" variant="outline" onClick={() => setOpen({ what: 'type' })}>{NEW} New kind</Button>}>
          {kinds.length > 0 && (
            <List>
              {kinds.map((t) => <ListRow key={t.id} title={t.name} meta={`${plural(t.daysPerYear, 'day')} a year`} actions={<Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setOpen({ what: 'type', type: t })}>Edit</Button>} />)}
            </List>
          )}
        </Section>
      )}
      {open?.what === 'ask' && (
        <RecordForm
          title="Ask for leave"
          description="Weekends don't count. Your manager decides."
          submitLabel="Ask for leave"
          initial={{ typeId: kinds[0]?.id ?? '' }}
          fields={[
            { key: 'typeId', label: 'Kind', type: 'select', required: true, options: kinds.map((t) => ({ value: t.id, label: left(t.id) === undefined ? t.name : `${t.name}, ${plural(left(t.id)!, 'day')} left` })) },
            { key: 'from', label: 'First day', type: 'date', required: true, half: true },
            { key: 'to', label: 'Last day', type: 'date', required: true, half: true },
            { key: 'reason', label: 'Reason', type: 'textarea', maxLength: 500 },
          ]}
          onSubmit={async (v) => { await requestLeave(v); await Promise.all([leave.reload(), bal.reload()]); }}
          onClose={close}
        />
      )}
      {open?.what === 'decide' && l && (
        <RecordForm
          title={`${open.approve ? 'Approve' : 'Decline'} leave for ${l.personName}`}
          description={`${l.type}, ${dateRange(l.from, l.to)} (${plural(l.days, 'day')}).`}
          submitLabel={open.approve ? 'Approve' : 'Decline'}
          fields={[{ key: 'note', label: open.approve ? 'Note' : 'Why not?', type: 'textarea', required: !open.approve, maxLength: 1000 }]}
          onSubmit={async (v) => { await decideLeave(l.id, !!open.approve, v.note); await leave.reload(); }}
          onClose={close}
        />
      )}
      {open?.what === 'type' && (
        <RecordForm
          title={open.type ? 'Edit kind of leave' : 'New kind of leave'}
          submitLabel={open.type ? 'Save' : 'Add'}
          initial={open.type && { name: open.type.name, daysPerYear: String(open.type.daysPerYear) }}
          fields={[{ key: 'name', label: 'Name', required: true, maxLength: 60 }, { key: 'daysPerYear', label: 'Days a year', type: 'number', required: true, min: 0, max: 366 }]}
          onSubmit={async (v) => { await saveLeaveType(open.type?.id ?? null, { name: v.name, daysPerYear: Number(v.daysPerYear) }); await Promise.all([types.reload(), bal.reload()]); }}
          onClose={close}
        />
      )}
    </div>
  );
}

// ---- Reviews

const RATINGS = ['1, well below what is needed', '2, below what is needed', '3, does the job well', '4, better than expected', '5, outstanding'].map((label, i) => ({ value: String(i + 1), label }));

function Reviews() {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const c = useData('review-cycles', () => cycles(), []);
  const r = useData('reviews', () => reviews(), []);
  const act = useAct(c.reload, r.reload);
  const [starting, setStarting] = useState(false);
  const [writing, setWriting] = useState<Review | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const all = rows(r.data);
  const shown = rows(c.data).filter((x) => manager || all.some((v) => v.cycleId === x.id));

  const cycle = (x: Cycle) => {
    const list = all.filter((v) => v.cycleId === x.id);
    const mayWrite = (v: Review) => v.reviewerId === me.user.membershipId && x.status === 'open';
    return (
      <Section
        key={x.id}
        title={<span className="flex flex-wrap items-center gap-2">{x.name}<StatusBadge status={x.status} /></span>}
        description={`${dateRange(x.startsOn, x.endsOn)} · ${list.filter((v) => v.status === 'submitted').length} of ${list.length} written`}
        actions={manager && x.status === 'open' && <Button size="sm" variant="outline" aria-label={`Close ${x.name}`} onClick={() => { if (window.confirm(`Close ${x.name}? No more reviews can be written in it.`)) void act(() => closeCycle(x.id)); }}>Close cycle</Button>}
      >
        <DataList
          label={`Reviews in ${x.name}`}
          rows={list}
          rowKey={(v) => v.id}
          columns={[
            {
              key: 'who',
              header: 'Person',
              className: 'max-w-96 align-top',
              sort: (v) => v.revieweeName,
              cell: (v) => (
                <>
                  <span className="flex items-center gap-2 font-medium text-foreground"><PersonAvatar membershipId={v.revieweeId} name={v.revieweeName} size="sm" />{v.revieweeName}</span>
                  {reading === v.id && <div id={`rv-${v.id}`} className="mt-2 whitespace-normal">{v.notes ? <FormattedText text={v.notes} /> : <p className="text-muted-foreground">No notes were written.</p>}</div>}
                </>
              ),
            },
            { key: 'by', header: 'Reviewed by', className: 'align-top', sort: (v) => v.reviewerName, cell: (v) => v.reviewerName },
            { key: 'status', header: 'Status', className: 'align-top', sort: (v) => v.status, cell: (v) => <StatusBadge status={v.status === 'submitted' ? 'done' : 'pending'} label={v.status === 'submitted' ? 'Written' : 'Not written yet'} /> },
            { key: 'rating', header: 'Rating', align: 'right', className: 'align-top', sort: (v) => v.rating ?? null, cell: (v) => (v.rating ? `${v.rating} of 5` : '–') },
            {
              key: 'actions',
              header: '',
              align: 'right',
              className: 'align-top',
              cell: (v) => (
                <div className="flex justify-end gap-2">
                  {v.status === 'submitted' && <Button size="sm" variant="ghost" aria-expanded={reading === v.id} aria-label={`Notes about ${v.revieweeName}`} onClick={() => setReading(reading === v.id ? null : v.id)}>{reading === v.id ? 'Hide' : 'Read'}</Button>}
                  {mayWrite(v) && <Button size="sm" variant={v.status === 'submitted' ? 'outline' : 'primary'} aria-label={`${v.status === 'submitted' ? 'Change' : 'Write'} the review of ${v.revieweeName}`} onClick={() => setWriting(v)}>{v.status === 'submitted' ? 'Change' : 'Write'}</Button>}
                </div>
              ),
            },
          ]}
          empty={<p className="text-sm text-muted-foreground">Nobody has a manager recorded, so there is nothing to review.</p>}
        />
      </Section>
    );
  };

  return (
    <div className="space-y-8">
      {manager && shown.length > 0 && <div className="flex justify-end"><Button size="sm" onClick={() => setStarting(true)}>{NEW} Start a cycle</Button></div>}
      {(c.error ?? r.error) && <p role="alert" className="text-sm text-destructive">{c.error ?? r.error}</p>}
      {c.data && r.data && shown.length === 0 && <EmptyState icon="rate_review" title="No reviews yet" description={manager ? 'Starting a cycle asks each manager to review the people who report to them.' : 'Reviews you write, and yours once written, show up here.'} cta={manager ? { label: 'Start a cycle', onClick: () => setStarting(true) } : undefined} />}
      {shown.map(cycle)}
      {starting && (
        <RecordForm
          title="Start a review cycle"
          description="Each manager is asked to review the people who report to them."
          submitLabel="Start"
          initial={{ startsOn: today() }}
          fields={[{ key: 'name', label: 'Name', required: true, maxLength: 80, placeholder: 'H1 review' }, { key: 'startsOn', label: 'Starts', type: 'date', required: true, half: true }, { key: 'endsOn', label: 'Ends', type: 'date', required: true, half: true }]}
          onSubmit={async (v) => { await startCycle(v); await Promise.all([c.reload(), r.reload()]); }}
          onClose={() => setStarting(false)}
        />
      )}
      {writing && (
        <RecordForm
          title={`Review of ${writing.revieweeName}`}
          description={`${writing.revieweeName} can read this once you submit it.`}
          submitLabel="Submit review"
          initial={{ rating: writing.rating ? String(writing.rating) : '', notes: writing.notes ?? '' }}
          fields={[{ key: 'rating', label: 'Rating', type: 'select', required: true, options: RATINGS }, { key: 'notes', label: 'What went well, and what to work on', type: 'textarea', required: true, maxLength: 10000 }]}
          onSubmit={async (v) => { await submitReview(writing.id, { rating: Number(v.rating), notes: v.notes ?? '' }); await r.reload(); }}
          onClose={() => setWriting(null)}
        />
      )}
    </div>
  );
}

// ---- One-to-ones

function OneToOnes() {
  const me = useMe();
  const { reports } = usePeople();
  const o = useData('one-on-ones', () => oneOnOnes(), []);
  const [open, setOpen] = useState<OneOnOne | 'new' | null>(null);
  const all = rows(o.data);
  const other = (x: OneOnOne) => (x.managerId === me.user.membershipId ? { id: x.reportId, name: x.reportName } : { id: x.managerId, name: x.managerName });
  const group = (title: string, list: OneOnOne[]) => list.length > 0 && (
    <Section title={title}>
      <List>
        {list.map((x) => {
          const p = other(x);
          return (
            <li key={x.id} className="space-y-3 px-4 py-3">
              <div className="flex items-center gap-3">
                <PersonAvatar membershipId={p.id} name={p.name} />
                <div className="min-w-0 flex-1"><p className="font-medium text-foreground">{p.name}</p><p className="text-xs text-muted-foreground">{shortDate(x.scheduledFor)}</p></div>
                <Button size="sm" variant="outline" aria-label={`Edit agenda and notes with ${p.name}, ${shortDate(x.scheduledFor)}`} onClick={() => setOpen(x)}>Edit</Button>
              </div>
              {(['agenda', 'notes'] as const).map((k) => x[k] && <div key={k}><p className="text-xs font-medium text-muted-foreground">{words(k)}</p><FormattedText text={x[k]} className="mt-1" /></div>)}
            </li>
          );
        })}
      </List>
    </Section>
  );
  const coming = all.filter((x) => x.scheduledFor >= today()).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  return (
    <div className="space-y-8">
      {reports.length > 0 && all.length > 0 && <div className="flex justify-end"><Button size="sm" onClick={() => setOpen('new')}>{NEW} Plan a one-to-one</Button></div>}
      {o.error && <p role="alert" className="text-sm text-destructive">{o.error}</p>}
      {o.data && all.length === 0 && <EmptyState icon="forum" title="No one-to-ones yet" description={reports.length ? 'Plan one with someone who reports to you. Only the two of you can read it.' : 'Your manager plans these. Only the two of you can read them.'} cta={reports.length ? { label: 'Plan a one-to-one', onClick: () => setOpen('new') } : undefined} />}
      {group('Coming up', coming)}
      {group('Earlier', all.filter((x) => x.scheduledFor < today()))}
      {open === 'new' && (
        <RecordForm
          title="Plan a one-to-one"
          description="Only the two of you can read the agenda and notes."
          submitLabel="Plan"
          initial={{ scheduledFor: today() }}
          fields={[{ key: 'reportId', label: 'With', type: 'select', required: true, options: reports }, { key: 'scheduledFor', label: 'Date', type: 'date', required: true }, { key: 'agenda', label: 'Agenda', type: 'textarea', maxLength: 5000 }]}
          onSubmit={async (v) => { await scheduleOneOnOne(v); await o.reload(); }}
          onClose={() => setOpen(null)}
        />
      )}
      {open && open !== 'new' && (
        <RecordForm
          title={`One-to-one with ${other(open).name}`}
          description={shortDate(open.scheduledFor)}
          submitLabel="Save"
          initial={{ agenda: open.agenda, notes: open.notes }}
          fields={[{ key: 'agenda', label: 'Agenda', type: 'textarea', maxLength: 5000 }, { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 10000 }]}
          onSubmit={async (v) => { await updateOneOnOne(open.id, v); await o.reload(); }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
