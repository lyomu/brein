'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { costCentres, decideOrder, invoices, orders, requestOrder, setInvoiceStatus, setOrderStatus, vendors } from '@/lib/business';
import { money } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);
const select = 'rounded border border-border bg-background px-2 py-1 text-xs';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Procurement</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <Tabs defaultValue="orders">
          <TabsList>
            <TabsTrigger value="orders">Purchase orders</TabsTrigger>
            {finance && <TabsTrigger value="invoices">Invoices</TabsTrigger>}
          </TabsList>
          <TabsContent value="orders">
            <form
              className="mb-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await requestOrder({ vendorId, costCentreId: centreId, description: what, amountCents: Math.round(Number(amount) * 100) });
                  setWhat('');
                  setAmount('');
                });
              }}
            >
              <div><Label htmlFor="po-vendor">Vendor</Label>
                <select id="po-vendor" className={select} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                  <option value="">Choose…</option>
                  {arr(v.data).filter((x) => x.status === 'active').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select></div>
              <div><Label htmlFor="po-centre">Cost centre</Label>
                <select id="po-centre" className={select} value={centreId} onChange={(e) => setCentreId(e.target.value)}>
                  <option value="">Choose…</option>
                  {arr(c.data).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
                </select></div>
              <div><Label htmlFor="po-what">What do you need?</Label><Input id="po-what" value={what} onChange={(e) => setWhat(e.target.value)} /></div>
              <div><Label htmlFor="po-amount">Amount</Label><Input id="po-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!vendorId || !centreId || !what || !amount}>Ask for an order</Button>
            </form>
            {arr(po.data).length === 0 && <EmptyState icon="shopping_cart" title="No purchase orders" description="Ask for one above. The cost centre's owner or finance decides it." />}
            <ul className="space-y-1 text-xs text-foreground">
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
              <ul className="space-y-1 text-xs text-foreground">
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
      </div>
    </div>
  );
}
