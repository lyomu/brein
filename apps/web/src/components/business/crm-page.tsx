'use client';

import { useState } from 'react';
import {
  Button,
  Dropdown,
  EmptyState,
  Field,
  Input,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addLead, contracts, convertLead, customers, leads, opportunities, pipeline, setLeadStatus, setStage } from '@/lib/business';
import { money } from '@/lib/operations';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);
const STAGES = ['prospecting', 'proposal', 'negotiation', 'won', 'lost'];

/** Operations → Customers: leads, customers, the pipeline, contracts. Needs the crm.manage permission. */
export function CrmPage() {
  const l = useData('crm-leads', () => leads(), []);
  const c = useData('crm-customers', () => customers(), []);
  const o = useData('crm-opps', () => opportunities(), []);
  const k = useData('crm-contracts', () => contracts(), []);
  const p = useData('crm-pipeline', () => pipeline(), null);
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');

  const act = async (f: () => Promise<unknown>) => {
    try {
      await f();
      void l.reload();
      void c.reload();
      void o.reload();
      void k.reload();
      void p.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  if (l.error) return <EmptyState icon="lock" title="Customers aren't available to you" description="Ask an owner or admin for the customer relationships permission." />;

  return (
    <Page title="Customers">
        {p.data && <p className="mb-3 text-xs text-muted-foreground">Pipeline: {money(p.data.prospectingCents + p.data.proposalCents + p.data.negotiationCents)} open · {money(p.data.wonCents)} won</p>}
        <Tabs defaultValue="leads">
          <TabsList>
            <TabsTrigger value="leads">Leads</TabsTrigger>
            <TabsTrigger value="customers">Customers</TabsTrigger>
            <TabsTrigger value="opportunities">Opportunities</TabsTrigger>
            <TabsTrigger value="contracts">Contracts</TabsTrigger>
          </TabsList>
          <TabsContent value="leads">
            <form className="mb-3 flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addLead({ name, company }); setName(''); setCompany(''); }); }}>
              <Field id="lead-name" label="Lead name"><Input id="lead-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field id="lead-company" label="Company"><Input id="lead-company" value={company} onChange={(e) => setCompany(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!name}>Add lead</Button>
            </form>
            {arr(l.data).length === 0 && <EmptyState icon="person_search" title="No leads yet" description="Add the people you might sell to." />}
            <ul className="space-y-1 text-sm text-foreground">
              {arr(l.data).map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">{x.name}{x.company ? `, ${x.company}` : ''} · {x.status}</span>
                  {x.status === 'new' && <Button size="sm" variant="ghost" aria-label={`Mark ${x.name} contacted`} onClick={() => void act(() => setLeadStatus(x.id, 'contacted'))}>Contacted</Button>}
                  {(x.status === 'contacted' || x.status === 'new') && <Button size="sm" variant="ghost" aria-label={`Mark ${x.name} qualified`} onClick={() => void act(() => setLeadStatus(x.id, 'qualified'))}>Qualified</Button>}
                  {x.status !== 'converted' && x.status !== 'lost' && <Button size="sm" variant="outline" aria-label={`Convert ${x.name}`} onClick={() => void act(() => convertLead(x.id))}>Convert to customer</Button>}
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="customers">
            {arr(c.data).length === 0 && <EmptyState icon="handshake" title="No customers yet" description="Convert a lead to make one." />}
            <ul className="space-y-1 text-sm text-foreground">
              {arr(c.data).map((x) => <li key={x.id}>{x.name} · owner {x.ownerName} · {x.openOpportunities} open · {money(x.wonCents)} won · onboarding {x.onboardingDone}/{x.onboardingTotal}</li>)}
            </ul>
          </TabsContent>
          <TabsContent value="opportunities">
            {arr(o.data).length === 0 && <EmptyState icon="trending_up" title="No opportunities" description="Add one to a customer through the API for now." />}
            <ul className="space-y-1 text-sm text-foreground">
              {arr(o.data).map((x) => (
                <li key={x.id} className="flex items-center gap-2">
                  <span className="flex-1">{x.customerName} · {x.name} · {money(x.amountCents)}</span>
                  <Dropdown aria-label={`Stage of ${x.name}`} className="w-auto min-w-40" value={x.stage} onChange={(v) => void act(() => setStage(x.id, v))} options={STAGES.map((s) => ({ value: s, label: s }))} />
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="contracts">
            {arr(k.data).length === 0 && <EmptyState icon="description" title="No contracts" description="Winning an opportunity drafts its contract." />}
            <ul className="space-y-1 text-sm text-foreground">
              {arr(k.data).map((x) => <li key={x.id}>{x.title} · {x.customerName} · {money(x.valueCents)} · {x.status}{x.endsOn ? ` · ends ${x.endsOn}` : ''}</li>)}
            </ul>
          </TabsContent>
        </Tabs>
      </Page>
  );
}
