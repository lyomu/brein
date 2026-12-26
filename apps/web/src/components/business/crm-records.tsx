'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Icon, List, ListRow, Page, Section, StatGroup, toast } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { useHomeCurrency } from '@/components/operations/ops-parts';
import { ActionMenu, Facts, RecordLayout, rows, StatusBadge, useAct, words } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import {
  contract,
  createCrmInvoice,
  createQuote,
  crmInvoiceHref,
  crmInvoices,
  customers,
  deleteContract,
  history,
  lead,
  opportunity,
  quotes,
  renewContract,
  setContract,
  setLeadStatus,
  setStage,
  type Contract,
  type LeadDetail,
  type Opportunity,
} from '@/lib/business';
import { contractDocument } from '@/lib/documents/business-docs';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { canRenew, contractHref } from './contracts-table';
import { ActivateContract, ContractForm, ConvertLeadForm, LeadForm, LostForm, OpportunityForm } from './crm-forms';
import { CrmInvoicesTable } from './crm-invoices';
import { DocumentButtons } from './document-buttons';
import { DocumentView } from './document-view';
import { STAGES } from './pipeline-board';
import { quoteHref, QuotesTable } from './quotes-table';

const crm = (tab: string, label: string) => <Link href={`/operations/crm?tab=${tab}`} className="hover:underline">{label}</Link>;
const OPEN = ['prospecting', 'proposal', 'negotiation'];

function Loading({ title, error, crumb }: { title: string; error: string | null; crumb: React.ReactNode }) {
  return <Page title={error ? title : 'Loading…'} breadcrumb={crumb}>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</Page>;
}

/** One contract: its terms and renewal, files, the invoices made from it, and what can happen next. */
export function ContractPage({ id }: { id: string }) {
  const router = useRouter();
  const me = useMe();
  const home = useHomeCurrency();
  const k = useData(`crm-contract-${id}`, () => contract(id), null as Contract | null);
  const bills = useData(k.data ? `crm-invoices-${k.data.customerId}` : null, () => crmInvoices({ customerId: k.data!.customerId }), []);
  const act = useAct(k.reload);
  const [open, setOpen] = useState<'edit' | 'start' | null>(null);
  const c = k.data;
  const crumb = crm('contracts', 'Contracts');
  if (!c) return <Loading title="Contract" error={k.error} crumb={crumb} />;
  const doc = () => contractDocument(c, me.tenant.name, home);
  const fromThis = rows(bills.data).filter((i) => i.contractId === c.id);

  return (
    <Page
      title={c.title}
      breadcrumb={<>{crumb} · <Link href={`/operations/crm/${c.customerId}`} className="hover:underline">{c.customerName}</Link></>}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /> {moneyIn(c.valueCents, home)}</span>}
      actions={
        <>
          {c.status === 'draft' && <Button size="sm" onClick={() => setOpen('start')}><Icon name="play_arrow" size={16} /> Activate</Button>}
          {canRenew(c) && <Button size="sm" variant="outline" onClick={() => void act(async () => router.push(contractHref((await renewContract(c.id)).id)), 'The renewal is drafted.')}><Icon name="autorenew" size={16} /> Renew</Button>}
          {c.status !== 'terminated' && <Button size="sm" variant="outline" onClick={() => void act(async () => router.push(crmInvoiceHref((await createCrmInvoice({ contractId: c.id })).id)), 'An invoice is drafted for this contract.')}><Icon name="receipt_long" size={16} /> Create invoice</Button>}
          <DocumentButtons build={doc} />
          <ActionMenu
            label="Contract actions"
            actions={[
              { label: 'Edit', icon: 'edit', hidden: c.status === 'terminated', onSelect: () => setOpen('edit') },
              { label: 'Terminate', icon: 'block', hidden: c.status === 'terminated' || c.status === 'draft', onSelect: () => { if (window.confirm(`End “${c.title}” now? An ended contract can't be changed again.`)) void act(() => setContract(c.id, { status: 'terminated' }), 'Contract ended.'); } },
              { label: 'Remove draft', icon: 'delete', hidden: c.status !== 'draft', onSelect: () => { if (window.confirm(`Remove the draft “${c.title}” and its files?`)) void deleteContract(c.id).then(() => router.push(`/operations/crm/${c.customerId}`), () => toast.error("Couldn't remove it.")); } },
            ]}
          />
        </>
      }
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Customer', value: <Link href={`/operations/crm/${c.customerId}`} className="hover:underline">{c.customerName}</Link> },
                  ...(c.opportunityId ? [{ label: 'Opportunity', value: <Link href={`/operations/crm/opportunities/${c.opportunityId}`} className="hover:underline">{c.opportunityName}</Link> }] : []),
                  { label: 'Starts', value: shortDate(c.startsOn) || 'Not set' },
                  { label: 'Ends', value: shortDate(c.endsOn) || 'Not set' },
                  { label: 'Renewal', value: c.autoRenew ? 'Renews by itself' : 'Ends unless renewed' },
                  { label: 'Notice', value: c.noticeDays ? `${c.noticeDays} days` : 'None' },
                  ...(c.renewedFromId ? [{ label: 'Renews', value: <Link href={contractHref(c.renewedFromId)} className="hover:underline">The earlier contract</Link> }] : []),
                  ...(c.renewedById ? [{ label: 'Renewed by', value: <Link href={contractHref(c.renewedById)} className="hover:underline">The next contract</Link> }] : []),
                  { label: 'Added', value: shortDate(c.createdOn) },
                ]}
              />
            </Section>
            <RecordFiles type="contract" id={c.id} canEdit={c.status !== 'terminated'} title="Signed copies and files" />
          </>
        }
      >
        {c.notes && <Section title="Notes"><FormattedText text={c.notes} /></Section>}
        <Section title="Invoices from this contract">
          <CrmInvoicesTable invoices={fromThis} empty={bills.data && <p className="text-sm text-muted-foreground">Nothing invoiced for this contract yet.</p>} />
        </Section>
        <Section title="The document"><DocumentView doc={doc()} /></Section>
      </RecordLayout>
      {open === 'edit' && <ContractForm contract={c} onClose={() => setOpen(null)} onSaved={() => void k.reload()} />}
      {open === 'start' && <ActivateContract contract={c} onClose={() => setOpen(null)} onSaved={() => void k.reload()} />}
    </Page>
  );
}

/** One lead: who they are, the mail with them, and turning them into a customer. */
export function LeadPage({ id }: { id: string }) {
  const router = useRouter();
  const l = useData(`crm-lead-${id}`, () => lead(id), null as LeadDetail | null);
  const all = useData('crm-customers', () => customers(), []);
  const act = useAct(l.reload);
  const [open, setOpen] = useState<'edit' | 'convert' | null>(null);
  const crumb = crm('leads', 'Leads');
  if (!l.data) return <Loading title="Lead" error={l.error} crumb={crumb} />;
  const { lead: x, mail } = l.data;
  const done = x.status === 'converted';

  return (
    <Page
      title={x.name}
      breadcrumb={crumb}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={x.status} /> {x.company}</span>}
      actions={
        done ? (
          x.customerId && <Button asChild size="sm" variant="outline"><Link href={`/operations/crm/${x.customerId}`}>Open customer</Link></Button>
        ) : (
          <>
            {x.status !== 'lost' && <Button size="sm" onClick={() => setOpen('convert')}><Icon name="how_to_reg" size={16} /> Convert</Button>}
            <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>
            <ActionMenu
              label="Lead actions"
              actions={[
                ...(['contacted', 'qualified', 'lost'] as const).filter((s) => s !== x.status).map((s) => ({ label: `Mark ${s}`, icon: s === 'lost' ? 'block' : 'check', onSelect: () => void act(() => setLeadStatus(x.id, s)) })),
                { label: 'Reopen', icon: 'undo', hidden: x.status !== 'lost', onSelect: () => void act(() => setLeadStatus(x.id, 'new')) },
              ]}
            />
          </>
        )
      }
    >
      <RecordLayout
        aside={
          <Section title="Details" size="card">
            <Facts
              items={[
                { label: 'Company', value: x.company },
                { label: 'Email', value: x.email && <a href={`mailto:${x.email}`} className="text-primary hover:underline">{x.email}</a> },
                { label: 'Came from', value: x.source },
                { label: 'Owner', value: x.ownerName },
                { label: 'Added', value: shortDate(x.createdOn) },
              ]}
            />
          </Section>
        }
      >
        <Section title="Mail" description={x.email ? `Linked by ${x.email}.` : 'Add their email to link mail with them.'}>
          {mail.length === 0 ? (
            <p className="text-sm text-muted-foreground">No mail with {x.name} yet.</p>
          ) : (
            <List>
              {mail.map((m) => (
                <ListRow
                  key={m.id}
                  leading={<Icon name="mail" size={18} className="text-muted-foreground" />}
                  title={m.link ? <Link href={m.link} className="hover:underline">{m.title}</Link> : m.title}
                  detail={m.body}
                  meta={shortDate(m.happenedAt)}
                />
              ))}
            </List>
          )}
        </Section>
      </RecordLayout>
      {open === 'edit' && <LeadForm lead={x} onClose={() => setOpen(null)} onSaved={() => void l.reload()} />}
      {open === 'convert' && (
        <ConvertLeadForm lead={x} customers={rows(all.data)} onClose={() => setOpen(null)} onSaved={(made) => { toast(`${x.name} is now a contact at ${made.name}.`); router.push(`/operations/crm/${made.id}`); }} />
      )}
    </Page>
  );
}

/** One deal: its stage, value and chance, its quotes and invoices, and what happened with the customer. */
export function OpportunityPage({ id }: { id: string }) {
  const router = useRouter();
  const home = useHomeCurrency();
  const o = useData(`crm-opp-${id}`, () => opportunity(id), null as Opportunity | null);
  const offers = useData(`crm-opp-${id}-quotes`, () => quotes({ opportunityId: id }), []);
  const bills = useData(`crm-opp-${id}-invoices`, () => crmInvoices({ opportunityId: id }), []);
  const log = useData(o.data ? `customer-${o.data.customerId}-history` : null, () => history(o.data!.customerId), []);
  const act = useAct(o.reload);
  const [open, setOpen] = useState<'edit' | 'lost' | null>(null);
  const d = o.data;
  const crumb = crm('opportunities', 'Opportunities');
  if (!d) return <Loading title="Opportunity" error={o.error} crumb={crumb} />;
  const isOpen = OPEN.includes(d.stage);
  const move = (stage: string) => (stage === 'lost' ? setOpen('lost') : void act(() => setStage(d.id, stage), stage === 'won' ? 'Won. Its contract is drafted and onboarding is ready.' : undefined));

  return (
    <Page
      title={d.name}
      breadcrumb={<>{crumb} · <Link href={`/operations/crm/${d.customerId}`} className="hover:underline">{d.customerName}</Link></>}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.stage} /> Owner {d.ownerName}</span>}
      actions={
        <>
          {isOpen && <Button size="sm" onClick={() => void act(async () => router.push(quoteHref((await createQuote(d.id)).id)))}><Icon name="request_quote" size={16} /> New quote</Button>}
          <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>
          <ActionMenu label="Move to stage" actions={STAGES.filter((s) => s !== d.stage).map((s) => ({ label: `Move to ${words(s)}`, icon: s === 'won' ? 'emoji_events' : s === 'lost' ? 'block' : 'arrow_forward', onSelect: () => move(s) }))} />
        </>
      }
    >
      <StatGroup
        className="md:grid-cols-3"
        stats={[
          { label: 'Value', value: moneyIn(d.amountCents, home) },
          { label: 'Chance of winning', value: isOpen ? `${d.probability}%` : '–', sub: d.ownProbability == null ? "The stage's usual figure" : 'Set for this deal' },
          { label: d.closedOn ? 'Closed' : 'Expected to close', value: shortDate(d.closedOn ?? d.expectedClose) || '–' },
        ]}
      />
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Customer', value: <Link href={`/operations/crm/${d.customerId}`} className="hover:underline">{d.customerName}</Link> },
                  { label: 'Stage', value: words(d.stage) },
                  { label: 'Owner', value: d.ownerName },
                  ...(d.lostReason ? [{ label: 'Why it was lost', value: d.lostReason }] : []),
                ]}
              />
            </Section>
            {d.notes && <Section title="Notes" size="card"><FormattedText text={d.notes} /></Section>}
          </>
        }
      >
        <Section title="Quotes">
          <QuotesTable quotes={rows(offers.data)} empty={offers.data && <p className="text-sm text-muted-foreground">{isOpen ? 'No quotes yet. Write one with New quote.' : 'No quotes were written for this deal.'}</p>} />
        </Section>
        <Section title="Invoices" description="Made from this deal's accepted quote.">
          <CrmInvoicesTable invoices={rows(bills.data)} empty={bills.data && <p className="text-sm text-muted-foreground">Nothing invoiced yet.</p>} />
        </Section>
        <Section title={`Activity with ${d.customerName}`}>
          {rows(log.data).length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing logged yet. Add calls, meetings and notes on the customer&apos;s page.</p>
          ) : (
            <List>
              {rows(log.data).slice(0, 10).map((h) => (
                <ListRow key={h.id} title={h.link ? <Link href={h.link} className="hover:underline">{h.title}</Link> : h.title} detail={[words(h.kind), h.contactName, h.authorName].filter(Boolean).join(' · ')} meta={shortDate(h.happenedAt)} />
              ))}
            </List>
          )}
        </Section>
      </RecordLayout>
      {open === 'edit' && <OpportunityForm opportunity={d} onClose={() => setOpen(null)} onSaved={() => void o.reload()} />}
      {open === 'lost' && <LostForm opportunity={d} onClose={() => setOpen(null)} onSaved={() => void o.reload()} />}
    </Page>
  );
}
