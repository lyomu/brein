'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, DataList, EmptyState, Icon, Page, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

import { ActionMenu, plural, rows, StatusBadge, useAct, useTab, words } from '@/components/records/parts';
import { contracts, convertLead, customers, leads, opportunities, setLeadStatus, setStage, type Lead, type Opportunity } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/money';
import { useData } from '@/lib/use-data';

import { ContractsTable } from './contracts-table';
import { ContractForm, CustomerForm, LeadForm, OpportunityForm } from './crm-forms';
import { PipelineBoard } from './pipeline-board';

const TABS = ['customers', 'leads', 'opportunities', 'contracts'] as const;
const ADD = { customers: 'New customer', leads: 'New lead', opportunities: 'New opportunity', contracts: 'New contract' };
const OPEN_STAGES = ['prospecting', 'proposal', 'negotiation'];
const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'lost', 'converted'].map((s) => ({ value: s, label: words(s) }));

/** Operations → Customers: customers, leads, the pipeline and contracts. Needs the crm.manage permission. */
export function CrmPage({ tab: initial }: { tab?: string } = {}) {
  const router = useRouter();
  const [tab, setTab] = useTab(TABS, initial);
  const l = useData('crm-leads', () => leads(), []);
  const c = useData('crm-customers', () => customers(), []);
  const o = useData('crm-opps', () => opportunities(), []);
  const k = useData('crm-contracts', () => contracts(), []);
  const [form, setForm] = useState<{ lead?: Lead; opportunity?: Opportunity } | null>(null);
  const reload = async () => { await Promise.all([l.reload(), c.reload(), o.reload(), k.reload()]); };
  const act = useAct(reload);

  if (l.error) return <EmptyState icon="lock" title="Customers aren't available to you" description="Ask an owner or admin for the customer relationships permission." />;

  const all = { customers: rows(c.data), leads: rows(l.data), opportunities: rows(o.data), contracts: rows(k.data) };
  const open = all.opportunities.filter((x) => OPEN_STAGES.includes(x.stage));
  const sum = (list: Opportunity[]) => money(list.reduce((n, x) => n + x.amountCents, 0));
  const won = all.opportunities.filter((x) => x.stage === 'won');
  const openLeads = all.leads.filter((x) => x.status !== 'converted' && x.status !== 'lost').length;

  const convert = (lead: Lead) => act(async () => {
    const made = await convertLead(lead.id);
    toast(`${made.name} is now a customer.`);
    router.push(`/operations/customers/${made.id}`);
  });
  const move = (x: Opportunity, stage: string) => act(() => setStage(x.id, stage), stage === 'won' ? 'Won. Its contract is drafted and onboarding is ready.' : undefined);
  const needsCustomer = (tab === 'opportunities' || tab === 'contracts') && all.customers.length === 0;

  return (
    <Page
      title="Customers"
      description="Who you sell to, what is in the pipeline and what has been agreed."
      actions={<Button size="sm" disabled={needsCustomer} title={needsCustomer ? 'Add a customer first' : undefined} onClick={() => setForm({})}><Icon name="add" size={16} /> {ADD[tab]}</Button>}
    >
      <StatGroup
        stats={[
          { label: 'Customers', value: all.customers.length },
          { label: 'Open leads', value: openLeads },
          { label: 'In the pipeline', value: sum(open), sub: plural(open.length, 'opportunity', 'opportunities') },
          { label: 'Won', value: sum(won), sub: plural(won.length, 'opportunity', 'opportunities') },
        ]}
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="customers">Customers</TabsTrigger>
          <TabsTrigger value="leads">Leads</TabsTrigger>
          <TabsTrigger value="opportunities">Opportunities</TabsTrigger>
          <TabsTrigger value="contracts">Contracts</TabsTrigger>
        </TabsList>
        <TabsContent value="customers">
          <DataList
            label="Customers"
            rows={all.customers}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.website} ${x.ownerName}`}
            initialSort={{ key: 'name' }}
            columns={[
              { key: 'name', header: 'Customer', sort: (x) => x.name.toLowerCase(), cell: (x) => <Link href={`/operations/customers/${x.id}`} className="font-medium text-foreground hover:underline">{x.name}</Link> },
              { key: 'owner', header: 'Owner', sort: (x) => x.ownerName, cell: (x) => x.ownerName },
              { key: 'open', header: 'In the pipeline', align: 'right', sort: (x) => x.openCents, cell: (x) => (x.openOpportunities ? `${money(x.openCents)} (${x.openOpportunities})` : '–') },
              { key: 'won', header: 'Won', align: 'right', sort: (x) => x.wonCents, cell: (x) => (x.wonCents ? money(x.wonCents) : '–') },
              { key: 'onboarding', header: 'Onboarding', sort: (x) => (x.onboardingTotal ? x.onboardingDone / x.onboardingTotal : null), cell: (x) => (x.onboardingTotal ? `${x.onboardingDone} of ${x.onboardingTotal} done` : '–') },
            ]}
            empty={c.data && <EmptyState icon="handshake" title="No customers yet" description="Add one, or convert a lead." cta={{ label: 'Add your first customer', onClick: () => setForm({}) }} />}
          />
        </TabsContent>
        <TabsContent value="leads">
          <DataList
            label="Leads"
            rows={all.leads}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.company} ${x.email} ${x.source}`}
            filters={[{ key: 'status', label: 'Status', options: LEAD_STATUSES, matches: (x, v) => x.status === v }]}
            columns={[
              { key: 'name', header: 'Lead', sort: (x) => x.name.toLowerCase(), cell: (x) => <><span className="block font-medium text-foreground">{x.name}</span>{x.company && <span className="block text-xs text-muted-foreground">{x.company}</span>}</> },
              { key: 'email', header: 'Email', cell: (x) => x.email || '–' },
              { key: 'source', header: 'Came from', sort: (x) => x.source || null, cell: (x) => x.source || '–' },
              { key: 'status', header: 'Status', sort: (x) => x.status, cell: (x) => <StatusBadge status={x.status} /> },
              { key: 'owner', header: 'Owner', sort: (x) => x.ownerName, cell: (x) => x.ownerName },
              { key: 'added', header: 'Added', sort: (x) => x.createdOn, cell: (x) => shortDate(x.createdOn) },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (x) => x.status === 'converted' ? (
                  <Link href={`/operations/customers/${x.customerId}`} className="text-primary hover:underline">Open customer</Link>
                ) : (
                  <div className="flex items-center justify-end gap-1">
                    {x.status !== 'lost' && <Button size="sm" variant="outline" aria-label={`Convert ${x.name}`} onClick={() => void convert(x)}>Convert</Button>}
                    <ActionMenu
                      label={`Actions for ${x.name}`}
                      actions={[
                        { label: 'Edit', icon: 'edit', onSelect: () => setForm({ lead: x }) },
                        ...(['contacted', 'qualified', 'lost'] as const).filter((s) => s !== x.status).map((s) => ({ label: `Mark ${s}`, icon: s === 'lost' ? 'block' : 'check', onSelect: () => void act(() => setLeadStatus(x.id, s)) })),
                        { label: 'Reopen', icon: 'undo', hidden: x.status !== 'lost', onSelect: () => void act(() => setLeadStatus(x.id, 'new')) },
                      ]}
                    />
                  </div>
                ),
              },
            ]}
            empty={l.data && <EmptyState icon="person_search" title="No leads yet" description="Add the people you might sell to." cta={{ label: 'Add your first lead', onClick: () => setForm({}) }} />}
          />
        </TabsContent>
        <TabsContent value="opportunities">
          {o.data && all.opportunities.length === 0 ? (
            <EmptyState icon="trending_up" title="No opportunities yet" description={needsCustomer ? 'Add a customer first, then the deals you are working on with them.' : 'Add the deals you are working on.'} cta={needsCustomer ? undefined : { label: 'Add your first opportunity', onClick: () => setForm({}) }} />
          ) : (
            <PipelineBoard opportunities={all.opportunities} onMove={(x, s) => void move(x, s)} onEdit={(opportunity) => setForm({ opportunity })} />
          )}
        </TabsContent>
        <TabsContent value="contracts">
          <ContractsTable contracts={all.contracts} reload={k.reload} showCustomer empty={k.data && <EmptyState icon="description" title="No contracts yet" description="Winning an opportunity drafts its contract, or add one yourself." />} />
        </TabsContent>
      </Tabs>
      {form && (tab === 'customers' ? (
        <CustomerForm onClose={() => setForm(null)} onSaved={(id) => router.push(`/operations/customers/${id}`)} />
      ) : tab === 'leads' ? (
        <LeadForm lead={form.lead} onClose={() => setForm(null)} onSaved={() => void reload()} />
      ) : tab === 'opportunities' ? (
        <OpportunityForm opportunity={form.opportunity} customers={all.customers} onClose={() => setForm(null)} onSaved={() => void reload()} />
      ) : (
        <ContractForm customers={all.customers} onClose={() => setForm(null)} onSaved={() => void reload()} />
      ))}
    </Page>
  );
}
