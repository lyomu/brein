'use client';

import Link, { useRouter } from '@/lib/nav';
import { useEffect, useRef, useState } from 'react';
import { Button, DataList, EmptyState, Icon, Page, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

import { RecordForm } from '@/components/records/record-form';
import { ActionMenu, plural, rows, StatusBadge, useAct, useTab, words } from '@/components/records/parts';
import {
  contracts,
  createQuote,
  crmExportUrl,
  crmInvoices,
  customers,
  deleteLead,
  deleteOpportunity,
  deleteProduct,
  leads,
  opportunities,
  products,
  quotes,
  setLeadStatus,
  setStage,
  type CrmImportKind,
  type Lead,
  type Opportunity,
  type Product,
} from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money, percentFromBp } from '@/lib/money';
import { useData } from '@/lib/use-data';

import { ContractsTable } from './contracts-table';
import { CrmImport } from './crm-import';
import { CrmInvoicesTable, NewCrmInvoiceForm } from './crm-invoices';
import { ContractForm, ConvertLeadForm, CustomerForm, LeadForm, LostForm, OpportunityForm, ProductForm } from './crm-forms';
import { PipelineBoard } from './pipeline-board';
import { quoteHref, QuotesTable } from './quotes-table';

const TABS = ['customers', 'leads', 'opportunities', 'quotes', 'invoices', 'contracts', 'products'] as const;
const ADD = { customers: 'New customer', leads: 'New lead', opportunities: 'New opportunity', quotes: 'New quote', invoices: 'New invoice', contracts: 'New contract', products: 'New product' };
const IMPORTS: Partial<Record<(typeof TABS)[number], CrmImportKind>> = { customers: 'customers', leads: 'leads' };
const OPEN_STAGES = ['prospecting', 'proposal', 'negotiation'];
const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'lost', 'converted'].map((s) => ({ value: s, label: words(s) }));

type Form =
  | { what: 'add' }
  | { what: 'lead'; lead: Lead }
  | { what: 'convert'; lead: Lead }
  | { what: 'opportunity'; opportunity: Opportunity }
  | { what: 'lost'; opportunity: Opportunity }
  | { what: 'product'; product: Product }
  | { what: 'import' };

/** Operations → CRM: customers, leads, the pipeline, quotes, invoices, contracts and products. Needs the crm.manage permission. */
export function CrmPage({ tab: initial, lead: linkedLead }: { tab?: string; lead?: string } = {}) {
  const router = useRouter();
  const [tab, setTab] = useTab(TABS, initial ?? (linkedLead ? 'leads' : undefined));
  const [archived, setArchived] = useState(false);
  const l = useData('crm-leads', () => leads(), []);
  const c = useData('crm-customers', () => customers(), []);
  const gone = useData(archived ? 'crm-customers-archived' : null, () => customers(true), []);
  const o = useData('crm-opps', () => opportunities(), []);
  const k = useData('crm-contracts', () => contracts(), []);
  const q = useData(tab === 'quotes' ? 'crm-quotes' : null, () => quotes(), []);
  const p = useData(tab === 'products' ? 'crm-products' : null, () => products(), []);
  const inv = useData(tab === 'invoices' ? 'crm-invoices' : null, () => crmInvoices(), []);
  const [form, setForm] = useState<Form | null>(null);
  const reload = async () => { await Promise.all([l.reload(), c.reload(), o.reload(), k.reload(), ...(archived ? [gone.reload()] : []), ...(tab === 'quotes' ? [q.reload()] : []), ...(tab === 'products' ? [p.reload()] : []), ...(tab === 'invoices' ? [inv.reload()] : [])]); };
  const act = useAct(reload);

  // A lead found in search opens straight away, once.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const found = linkedLead && opened.current !== linkedLead ? rows(l.data).find((x) => x.id === linkedLead) : undefined;
    if (!found) return;
    opened.current = linkedLead!;
    if (found.status !== 'converted') setForm({ what: 'lead', lead: found });
  }, [linkedLead, l.data]);

  if (l.error) return <EmptyState icon="lock" title="Customers aren't available to you" description="Ask an owner or admin for the customer relationships permission." />;

  const all = { customers: rows(c.data), leads: rows(l.data), opportunities: rows(o.data), contracts: rows(k.data), quotes: rows(q.data), products: rows(p.data) };
  const open = all.opportunities.filter((x) => OPEN_STAGES.includes(x.stage));
  const sum = (list: Opportunity[]) => money(list.reduce((n, x) => n + x.amountCents, 0));
  const weighted = money(Math.round(open.reduce((n, x) => n + (x.amountCents * x.probability) / 100, 0)));
  const won = all.opportunities.filter((x) => x.stage === 'won');
  const openLeads = all.leads.filter((x) => x.status !== 'converted' && x.status !== 'lost').length;

  const move = (x: Opportunity, stage: string) => {
    if (stage === 'lost') setForm({ what: 'lost', opportunity: x });
    else void act(() => setStage(x.id, stage), stage === 'won' ? 'Won. Its contract is drafted and onboarding is ready.' : undefined);
  };
  const removeDeal = (x: Opportunity) => { if (window.confirm(`Remove “${x.name}” and its quotes?`)) void act(() => deleteOpportunity(x.id), 'Opportunity removed.'); };
  const needsCustomer = (tab === 'opportunities' || tab === 'contracts' || tab === 'invoices') && all.customers.length === 0;
  const needsDeal = tab === 'quotes' && open.length === 0;
  const importKind = IMPORTS[tab];

  return (
    <Page
      title="CRM"
      description="Who you sell to, what is in the pipeline and what has been agreed."
      actions={
        <>
          <Button asChild size="sm" variant="outline"><Link href="/operations/crm/templates"><Icon name="description" size={16} /> Templates</Link></Button>
          {importKind && <Button size="sm" variant="outline" onClick={() => setForm({ what: 'import' })}><Icon name="upload" size={16} /> Import</Button>}
          {tab !== 'invoices' && <Button asChild size="sm" variant="outline"><a href={crmExportUrl(tab)} download><Icon name="download" size={16} /> Export</a></Button>}
          <Button size="sm" disabled={needsCustomer || needsDeal} title={needsCustomer ? 'Add a customer first' : needsDeal ? 'Add an open opportunity first' : undefined} onClick={() => setForm({ what: 'add' })}>
            <Icon name="add" size={16} /> {ADD[tab]}
          </Button>
        </>
      }
    >
      <StatGroup
        stats={[
          { label: 'Customers', value: all.customers.length },
          { label: 'Open leads', value: openLeads },
          { label: 'In the pipeline', value: sum(open), sub: plural(open.length, 'opportunity', 'opportunities') },
          { label: 'Weighted pipeline', value: weighted, sub: 'each deal at its chance of winning' },
          { label: 'Won', value: sum(won), sub: plural(won.length, 'opportunity', 'opportunities') },
        ]}
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="customers">Customers</TabsTrigger>
          <TabsTrigger value="leads">Leads</TabsTrigger>
          <TabsTrigger value="opportunities">Opportunities</TabsTrigger>
          <TabsTrigger value="quotes">Quotes</TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="contracts">Contracts</TabsTrigger>
          <TabsTrigger value="products">Products</TabsTrigger>
        </TabsList>
        <TabsContent value="customers" className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" aria-pressed={archived} onClick={() => setArchived((a) => !a)}>
              <Icon name={archived ? 'arrow_back' : 'inventory_2'} size={16} /> {archived ? 'Back to current customers' : 'Show archived customers'}
            </Button>
          </div>
          <DataList
            label={archived ? 'Archived customers' : 'Customers'}
            rows={archived ? rows(gone.data) : all.customers}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.website} ${x.ownerName} ${x.industry} ${x.email}`}
            initialSort={{ key: 'name' }}
            columns={[
              { key: 'name', header: 'Customer', sort: (x) => x.name.toLowerCase(), cell: (x) => <Link href={`/operations/crm/${x.id}`} className="font-medium text-foreground hover:underline">{x.name}</Link> },
              { key: 'owner', header: 'Owner', sort: (x) => x.ownerName, cell: (x) => x.ownerName },
              { key: 'open', header: 'In the pipeline', align: 'right', sort: (x) => x.openCents, cell: (x) => (x.openOpportunities ? `${money(x.openCents)} (${x.openOpportunities})` : '–') },
              { key: 'won', header: 'Won', align: 'right', sort: (x) => x.wonCents, cell: (x) => (x.wonCents ? money(x.wonCents) : '–') },
              { key: 'owed', header: 'Outstanding', align: 'right', sort: (x) => x.outstandingCents, cell: (x) => (x.outstandingCents ? money(x.outstandingCents) : '–') },
              { key: 'onboarding', header: 'Onboarding', sort: (x) => (x.onboardingTotal ? x.onboardingDone / x.onboardingTotal : null), cell: (x) => (x.onboardingTotal ? `${x.onboardingDone} of ${x.onboardingTotal} done` : '–') },
            ]}
            empty={archived
              ? gone.data && <EmptyState icon="inventory_2" title="Nothing archived" description="Archive a customer from their page once nothing is open with them." />
              : c.data && <EmptyState icon="handshake" title="No customers yet" description="Add one, convert a lead, or import a list." cta={{ label: 'Add your first customer', onClick: () => setForm({ what: 'add' }) }} />}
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
              { key: 'name', header: 'Lead', sort: (x) => x.name.toLowerCase(), cell: (x) => <><Link href={`/operations/crm/leads/${x.id}`} className="block font-medium text-foreground hover:underline">{x.name}</Link>{x.company && <span className="block text-xs text-muted-foreground">{x.company}</span>}</> },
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
                  <Link href={`/operations/crm/${x.customerId}`} className="text-primary hover:underline">Open customer</Link>
                ) : (
                  <div className="flex items-center justify-end gap-1">
                    {x.status !== 'lost' && <Button size="sm" variant="outline" aria-label={`Convert ${x.name}`} onClick={() => setForm({ what: 'convert', lead: x })}>Convert</Button>}
                    <ActionMenu
                      label={`Actions for ${x.name}`}
                      actions={[
                        { label: 'Edit', icon: 'edit', onSelect: () => setForm({ what: 'lead', lead: x }) },
                        ...(['contacted', 'qualified', 'lost'] as const).filter((s) => s !== x.status).map((s) => ({ label: `Mark ${s}`, icon: s === 'lost' ? 'block' : 'check', onSelect: () => void act(() => setLeadStatus(x.id, s)) })),
                        { label: 'Reopen', icon: 'undo', hidden: x.status !== 'lost', onSelect: () => void act(() => setLeadStatus(x.id, 'new')) },
                        { label: 'Delete', icon: 'delete', onSelect: () => { if (window.confirm(`Delete the lead ${x.name}?`)) void act(() => deleteLead(x.id), 'Lead deleted.'); } },
                      ]}
                    />
                  </div>
                ),
              },
            ]}
            empty={l.data && <EmptyState icon="person_search" title="No leads yet" description="Add the people you might sell to, or import a list." cta={{ label: 'Add your first lead', onClick: () => setForm({ what: 'add' }) }} />}
          />
        </TabsContent>
        <TabsContent value="opportunities">
          {o.data && all.opportunities.length === 0 ? (
            <EmptyState icon="trending_up" title="No opportunities yet" description={needsCustomer ? 'Add a customer first, then the deals you are working on with them.' : 'Add the deals you are working on.'} cta={needsCustomer ? undefined : { label: 'Add your first opportunity', onClick: () => setForm({ what: 'add' }) }} />
          ) : (
            <PipelineBoard opportunities={all.opportunities} onMove={move} onEdit={(opportunity) => setForm({ what: 'opportunity', opportunity })} onDelete={removeDeal} />
          )}
        </TabsContent>
        <TabsContent value="quotes">
          <QuotesTable quotes={all.quotes} showCustomer empty={q.data && <EmptyState icon="request_quote" title="No quotes yet" description={needsDeal ? 'Quotes belong to an open opportunity. Add one first.' : 'Write one for an open opportunity.'} cta={needsDeal ? undefined : { label: 'Write your first quote', onClick: () => setForm({ what: 'add' }) }} />} />
        </TabsContent>
        <TabsContent value="invoices">
          <CrmInvoicesTable invoices={rows(inv.data)} showCustomer empty={inv.data && <EmptyState icon="receipt_long" title="No invoices yet" description={needsCustomer ? 'Add a customer first.' : 'Invoice an accepted quote or a contract from its page, or write one here.'} cta={needsCustomer ? undefined : { label: 'Write your first invoice', onClick: () => setForm({ what: 'add' }) }} />} />
        </TabsContent>
        <TabsContent value="contracts">
          <ContractsTable contracts={all.contracts} reload={k.reload} showCustomer empty={k.data && <EmptyState icon="description" title="No contracts yet" description="Winning an opportunity drafts its contract, or add one yourself." />} />
        </TabsContent>
        <TabsContent value="products">
          <DataList
            label="Products"
            rows={all.products}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.code} ${x.description}`}
            filters={[{ key: 'active', label: 'Status', options: [{ value: 'yes', label: 'Available' }, { value: 'no', label: 'Retired' }], matches: (x, v) => x.active === (v === 'yes') }]}
            columns={[
              { key: 'name', header: 'Product', sort: (x) => x.name.toLowerCase(), cell: (x) => <><span className="block font-medium text-foreground">{x.name}</span>{x.description && <span className="block truncate text-xs text-muted-foreground">{x.description}</span>}</> },
              { key: 'code', header: 'Code', sort: (x) => x.code || null, cell: (x) => x.code || '–' },
              { key: 'status', header: 'Status', sort: (x) => (x.active ? 0 : 1), cell: (x) => <StatusBadge status={x.active ? 'active' : 'lost'} label={x.active ? 'Available' : 'Retired'} /> },
              { key: 'price', header: 'Unit price', align: 'right', sort: (x) => x.unitPriceCents, cell: (x) => `${money(x.unitPriceCents)}${x.unit ? ` / ${x.unit}` : ''}` },
              { key: 'tax', header: 'Tax', align: 'right', sort: (x) => x.taxRateBp, cell: (x) => (x.taxRateBp ? `${percentFromBp(x.taxRateBp)}%` : '–') },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (x) => (
                  <ActionMenu
                    label={`Actions for ${x.name}`}
                    actions={[
                      { label: 'Edit', icon: 'edit', onSelect: () => setForm({ what: 'product', product: x }) },
                      { label: 'Delete', icon: 'delete', hidden: x.used, onSelect: () => { if (window.confirm(`Delete ${x.name}?`)) void act(() => deleteProduct(x.id), 'Product deleted.'); } },
                    ]}
                  />
                ),
              },
            ]}
            empty={p.data && <EmptyState icon="inventory" title="No products yet" description="Add what you sell, so quotes can pick it with its price." cta={{ label: 'Add your first product', onClick: () => setForm({ what: 'add' }) }} />}
          />
        </TabsContent>
      </Tabs>
      {form?.what === 'add' && (tab === 'customers' ? (
        <CustomerForm onClose={() => setForm(null)} onSaved={(id) => router.push(`/operations/crm/${id}`)} />
      ) : tab === 'leads' ? (
        <LeadForm onClose={() => setForm(null)} onSaved={() => void reload()} />
      ) : tab === 'opportunities' ? (
        <OpportunityForm customers={all.customers} onClose={() => setForm(null)} onSaved={() => void reload()} />
      ) : tab === 'quotes' ? (
        <RecordForm
          title="New quote"
          description="A quote belongs to an open opportunity. It starts as a draft you can change."
          submitLabel="Write quote"
          fields={[{ key: 'opportunityId', label: 'Opportunity', type: 'select', required: true, options: open.map((x) => ({ value: x.id, label: `${x.name} · ${x.customerName}` })) }]}
          onSubmit={async (v) => router.push(quoteHref((await createQuote(v.opportunityId!)).id))}
          onClose={() => setForm(null)}
        />
      ) : tab === 'invoices' ? (
        <NewCrmInvoiceForm customers={all.customers} onClose={() => setForm(null)} />
      ) : tab === 'products' ? (
        <ProductForm onClose={() => setForm(null)} onSaved={() => void p.reload()} />
      ) : (
        <ContractForm customers={all.customers} onClose={() => setForm(null)} onSaved={() => void reload()} />
      ))}
      {form?.what === 'lead' && <LeadForm lead={form.lead} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {form?.what === 'convert' && (
        <ConvertLeadForm lead={form.lead} customers={all.customers} onClose={() => setForm(null)} onSaved={(made) => { toast(`${form.lead.name} is now a contact at ${made.name}.`); router.push(`/operations/crm/${made.id}`); }} />
      )}
      {form?.what === 'opportunity' && <OpportunityForm opportunity={form.opportunity} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {form?.what === 'lost' && <LostForm opportunity={form.opportunity} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {form?.what === 'product' && <ProductForm product={form.product} onClose={() => setForm(null)} onSaved={() => void p.reload()} />}
      {form?.what === 'import' && <CrmImport initial={importKind} onClose={() => setForm(null)} onDone={() => void reload()} />}
    </Page>
  );
}
