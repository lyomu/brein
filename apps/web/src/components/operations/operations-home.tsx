'use client';

import Link from 'next/link';
import { Avatar, AvatarFallback, Button, EmptyState, Icon, List, ListRow, Page, Section, StatGroup } from '@company-brain/design-system';

import { plural, StatusBadge, words } from '@/components/records/parts';
import { dateRange, shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { operationsHome, type DeskRequest, type OperationsHome } from '@/lib/operations';
import { useData } from '@/lib/use-data';

import { ApprovalRow } from './approvals-inbox';
import { SlaChip } from './ops-parts';

function RequestList({ items, empty }: { items: DeskRequest[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <List>
      {items.map((r) => (
        <ListRow
          key={r.id}
          title={<Link href={`/operations/requests/${r.id}`} className="hover:underline">{r.title}</Link>}
          detail={`${r.requesterName} · ${r.formName}`}
          meta={<span className="flex items-center gap-2"><StatusBadge status={r.status} /><SlaChip r={r} /></span>}
        />
      ))}
    </List>
  );
}

/**
 * Operations: what needs the person now (decisions, requests to work, reviews to write), what is coming
 * (one-to-ones, who's out), and where their own asks stand. Each block links to the screen that owns it.
 */
export function OperationsHomePage() {
  const h = useData('operations-home', () => operationsHome(), null as OperationsHome | null);
  const d = h.data;
  return (
    <Page
      title="Operations"
      description="What needs you across requests, people, money and purchasing."
      actions={<Button size="sm" variant="secondary" asChild><Link href="/operations/requests?tab=new"><Icon name="add" size={16} /> New request</Link></Button>}
    >
      {h.error && <p role="alert" className="text-sm text-destructive">{h.error}</p>}
      {!d && !h.error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {d && (
        <div className="space-y-8">
          <StatGroup
            stats={[
              { label: 'Waiting for your decision', value: d.approvals.length, sub: d.approvals.length ? 'Leave, money and orders' : 'All clear' },
              { label: 'Requests with you', value: d.queueCounts.mine, sub: d.queueCounts.unassigned ? `${d.queueCounts.unassigned} not picked up` : undefined },
              { label: 'Past their deadline', value: d.queueCounts.overdue, sub: d.queueCounts.overdue ? 'Needs attention' : 'None' },
              { label: 'Reviews to write', value: d.reviewsToWrite.length },
            ]}
          />

          <Section title="Needs your decision" actions={d.approvals.length > 0 && <Link href="/operations/approvals" className="text-sm text-primary hover:underline">See all approvals</Link>}>
            {d.approvals.length === 0
              ? <EmptyState icon="task_alt" title="Nothing waits for you" description="Leave, expenses, purchase orders and invoices you approve show up here." />
              : <ul className="space-y-3">{d.approvals.slice(0, 5).map((i) => <ApprovalRow key={`${i.kind}-${i.id}`} item={i} home={d.homeCurrency} onDone={h.reload} />)}</ul>}
          </Section>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-2">
            <Section title="Requests with you" size="card" actions={<Link href="/operations/requests?tab=queue&view=mine" className="text-sm text-primary hover:underline">Open the queue</Link>}>
              <RequestList items={d.assignedRequests} empty="No requests are assigned to you." />
            </Section>
            <Section title="Past their deadline" size="card" actions={d.overdueRequests.length > 0 && <Link href="/operations/requests?tab=queue&view=overdue" className="text-sm text-primary hover:underline">See all</Link>}>
              <RequestList items={d.overdueRequests} empty="Nothing you handle is late." />
            </Section>
            <Section title="Reviews to write" size="card">
              {d.reviewsToWrite.length === 0 ? <p className="text-sm text-muted-foreground">No reviews are waiting for you.</p> : (
                <List>
                  {d.reviewsToWrite.map((r) => (
                    <ListRow key={r.id} title={<Link href={`/operations/people/reviews/${r.id}`} className="hover:underline">{r.kind === 'self' ? 'Your self-review' : r.revieweeName}</Link>} detail={r.cycleName} meta={<StatusBadge status="pending" label="To write" />} />
                  ))}
                </List>
              )}
            </Section>
            <Section title="One-to-ones this week" size="card">
              {d.upcomingOneOnOnes.length === 0 ? <p className="text-sm text-muted-foreground">None in the next seven days.</p> : (
                <List>
                  {d.upcomingOneOnOnes.map((o) => (
                    <ListRow key={o.id} title={<Link href={`/operations/people/one-on-ones/${o.id}`} className="hover:underline">{o.managerName} and {o.reportName}</Link>} detail={plural(o.points.filter((p) => !p.done).length, 'talking point')} meta={shortDate(o.scheduledFor)} />
                  ))}
                </List>
              )}
            </Section>
          </div>

          <Section title="Who's out this week" actions={<Link href="/operations/people/leave" className="text-sm text-primary hover:underline">Leave calendar</Link>}>
            {d.outThisWeek.length === 0 ? <p className="text-sm text-muted-foreground">Everyone is in this week.</p> : (
              <ul className="flex flex-wrap gap-3">
                {d.outThisWeek.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
                    <Avatar size="sm"><AvatarFallback name={l.personName} /></Avatar>
                    <span><span className="font-medium text-foreground">{l.personName}</span> <span className="text-muted-foreground">{dateRange(l.from, l.to)}{l.status === 'pending' ? ' (asked)' : ''}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Your open asks">
            {d.myRequests.length + d.myLeave.length + d.myExpenses.length === 0 ? <p className="text-sm text-muted-foreground">Nothing you asked for is still open.</p> : (
              <List>
                {d.myRequests.map((r) => <ListRow key={r.id} leading={<Icon name="support_agent" size={20} className="text-muted-foreground" />} title={<Link href={`/operations/requests/${r.id}`} className="hover:underline">{r.title}</Link>} detail={r.assigneeName ? `With ${r.assigneeName}` : 'Not picked up yet'} meta={<StatusBadge status={r.status} label={r.status === 'waiting' ? 'Waiting for you' : undefined} />} />)}
                {d.myLeave.map((l) => <ListRow key={l.id} leading={<Icon name="beach_access" size={20} className="text-muted-foreground" />} title={<Link href="/operations/people/leave" className="hover:underline">{l.type} leave</Link>} detail={`${dateRange(l.from, l.to)} · ${plural(l.days, 'day')}`} meta={<StatusBadge status={l.status} />} />)}
                {d.myExpenses.map((e) => <ListRow key={e.id} leading={<Icon name="receipt_long" size={20} className="text-muted-foreground" />} title={<Link href={`/operations/finance/expenses/${e.id}`} className="hover:underline">{e.category}: {moneyIn(e.amountCents, e.currency)}</Link>} detail={e.waitingOn ? `Waiting for ${words(e.waitingOn).toLowerCase()}` : e.budgetName ?? 'No budget'} meta={<StatusBadge status={e.status} />} />)}
              </List>
            )}
          </Section>
        </div>
      )}
    </Page>
  );
}
