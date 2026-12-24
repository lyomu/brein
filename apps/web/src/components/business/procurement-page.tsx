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
import { costCentres, decideOrder, invoices, orders, requestOrder, setInvoiceStatus, setOrderStatus, vendors } from '@/lib/business';
import { money } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);

/** Operations → Procurement: purchase orders anyone can ask for, and the vendor invoices finance handles. */
export function ProcurementPage() {
  const me = useMe();
  const finance = !!me && can(me, 'finance.manage');
  const po = useData('po', () => orders(), []);
  const v = useData('vendors', () => vendors(), []);
  const c = useData('cost-centres', () => costCentres(), []);
  const inv = useData('invoices', () => (finance ? invoices() : Promise.resolve([])), []);
  const [vendorId, setVendorId] = useState('');
  const [centreId, setCentreId] = useState('');
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');

  const act = async (f: () => Promise<unknown>) => {
    try {
      await f();
      void po.reload();
      void inv.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <Page title="Procurement">
        <Tabs defaultValue="orders">
          <TabsList>
            <TabsTrigger value="orders">Purchase orders</TabsTrigger>
            {finance && <TabsTrigger value="invoices">Invoices</TabsTrigger>}
          </TabsList>
          <TabsContent value="orders">
            <form
              className="mb-3 flex flex-wrap items-end gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await requestOrder({ vendorId, costCentreId: centreId, description: what, amountCents: Math.round(Number(amount) * 100) });
                  setWhat('');
                  setAmount('');
                });
              }}
            >
              <Field id="po-vendor" label="Vendor">
                <Dropdown id="po-vendor" className="w-auto min-w-40" value={vendorId} onChange={(v) => setVendorId(v)} options={[{ value: '', label: 'Choose…' }, ...arr(v.data).filter((x) => x.status === 'active').map((x) => ({ value: x.id, label: x.name }))]} /></Field>
              <Field id="po-centre" label="Cost centre">
                <Dropdown id="po-centre" className="w-auto min-w-40" value={centreId} onChange={(v) => setCentreId(v)} options={[{ value: '', label: 'Choose…' }, ...arr(c.data).filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.code} ${x.name}` }))]} /></Field>
              <Field id="po-what" label="What do you need?"><Input id="po-what" value={what} onChange={(e) => setWhat(e.target.value)} /></Field>
              <Field id="po-amount" label="Amount"><Input id="po-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!vendorId || !centreId || !what || !amount}>Ask for an order</Button>
            </form>
            {arr(po.data).length === 0 && <EmptyState icon="shopping_cart" title="No purchase orders" description="Ask for one above. The cost centre's owner or finance decides it." />}
            <ul className="space-y-1 text-sm text-foreground">
              {arr(po.data).map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">PO-{x.number} · {x.vendorName} · {x.costCentreName} · {x.description} · {money(x.amountCents)} · {x.status} (asked by {x.requesterName})</span>
                  {x.canDecide && (<>
                    <Button size="sm" variant="outline" aria-label={`Approve PO-${x.number}`} onClick={() => void act(() => decideOrder(x.id, true))}>Approve</Button>
                    <Button size="sm" variant="ghost" aria-label={`Decline PO-${x.number}`} onClick={() => void act(() => decideOrder(x.id, false))}>Decline</Button>
                  </>)}
                  {finance && x.status === 'approved' && <Button size="sm" variant="ghost" aria-label={`Mark PO-${x.number} received`} onClick={() => void act(() => setOrderStatus(x.id, 'received'))}>Mark received</Button>}
                </li>
              ))}
            </ul>
          </TabsContent>
          {finance && (
            <TabsContent value="invoices">
              {arr(inv.data).length === 0 && <EmptyState icon="receipt_long" title="No invoices" description="Invoices are recorded by finance and checked against their purchase order." />}
              <ul className="space-y-1 text-sm text-foreground">
                {arr(inv.data).map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <span className="flex-1">{x.vendorName} · {x.number} · {money(x.amountCents)}{x.poNumber ? ` · PO-${x.poNumber}` : ''} · {x.status}{x.overOrder ? ' · more than the order' : ''}</span>
                    {x.status === 'received' && <Button size="sm" variant="outline" aria-label={`Approve invoice ${x.number}`} onClick={() => void act(() => setInvoiceStatus(x.id, 'approved'))}>Approve</Button>}
                    {x.status === 'approved' && <Button size="sm" variant="outline" aria-label={`Mark invoice ${x.number} paid`} onClick={() => void act(() => setInvoiceStatus(x.id, 'paid'))}>Mark paid</Button>}
                  </li>
                ))}
              </ul>
            </TabsContent>
          )}
        </Tabs>
      </Page>
  );
}
