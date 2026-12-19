'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Customers</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {p.data && <p className="mb-3 text-xs text-muted-foreground">Pipeline: {money(p.data.prospectingCents + p.data.proposalCents + p.data.negotiationCents)} open · {money(p.data.wonCents)} won</p>}
        <Tabs defaultValue="leads">
          <TabsList>
            <TabsTrigger value="leads">Leads</TabsTrigger>
            <TabsTrigger value="customers">Customers</TabsTrigger>
            <TabsTrigger value="opportunities">Opportunities</TabsTrigger>
            <TabsTrigger value="contracts">Contracts</TabsTrigger>
          </TabsList>
          <TabsContent value="leads">
            <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addLead({ name, company }); setName(''); setCompany(''); }); }}>
              <div><Label htmlFor="lead-name">Lead name</Label><Input id="lead-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div><Label htmlFor="lead-company">Company</Label><Input id="lead-company" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!name}>Add lead</Button>
            </form>
            {arr(l.data).length === 0 && <EmptyState icon="person_search" title="No leads yet" description="Add the people you might sell to." />}
            <ul className="space-y-1 text-xs text-foreground">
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
            <ul className="space-y-1 text-xs text-foreground">
              {arr(c.data).map((x) => <li key={x.id}>{x.name} · owner {x.ownerName} · {x.openOpportunities} open · {money(x.wonCents)} won · onboarding {x.onboardingDone}/{x.onboardingTotal}</li>)}
            </ul>
          </TabsContent>
          <TabsContent value="opportunities">
            {arr(o.data).length === 0 && <EmptyState icon="trending_up" title="No opportunities" description="Add one to a customer through the API for now." />}
            <ul className="space-y-1 text-xs text-foreground">
              {arr(o.data).map((x) => (
                <li key={x.id} className="flex items-center gap-2">
                  <span className="flex-1">{x.customerName} · {x.name} · {money(x.amountCents)}</span>
                  <select aria-label={`Stage of ${x.name}`} className="rounded border border-border bg-background px-2 py-1 text-xs" value={x.stage} onChange={(e) => void act(() => setStage(x.id, e.target.value))}>
                    {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="contracts">
            {arr(k.data).length === 0 && <EmptyState icon="description" title="No contracts" description="Winning an opportunity drafts its contract." />}
            <ul className="space-y-1 text-xs text-foreground">
              {arr(k.data).map((x) => <li key={x.id}>{x.title} · {x.customerName} · {money(x.valueCents)} · {x.status}{x.endsOn ? ` · ends ${x.endsOn}` : ''}</li>)}
            </ul>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
