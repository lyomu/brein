'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Button, DataList, EmptyState, Icon, Page, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger } from '@company-brain/design-system';

import { useHomeCurrency, useUrlTab } from '@/components/operations/ops-parts';
import { ActionMenu, plural, rows, StatusBadge, useAct } from '@/components/records/parts';
import { costCentres, exportUrl, invoices, orders, setVendorStatus, vendors, type CostCentre, type Vendor } from '@/lib/business';
import { moneyIn } from '@/lib/money';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { CostCentreForm, InvoiceForm, OrderForm, VendorForm } from './procurement-forms';
import { InvoicesTable, isLate, OrdersTable } from './procurement-tables';
import { LedgerExport, ProcurementSettings } from './procurement-settings';
import { SpendingView } from './spending-view';

const FINANCE_TABS = ['orders', 'invoices', 'vendors', 'centres', 'spending', 'settings'] as const;
const MEMBER_TABS = ['orders', 'vendors', 'centres'] as const;
const ADD: Record<string, string> = { orders: 'New order', invoices: 'New invoice', vendors: 'New vendor', centres: 'New cost centre' };

/** Operations → Procurement: orders anyone can ask for; invoices and spending for finance; vendors and cost centres. */
export function ProcurementPage({ tab: initial }: { tab?: string } = {}) {
  const me = useMe();
  const finance = can(me, 'finance.manage');
  const [tab, setTab] = useUrlTab<string>(finance ? FINANCE_TABS : MEMBER_TABS, initial);
  const home = useHomeCurrency();
  const [ledger, setLedger] = useState(false);
  const po = useData('orders', () => orders(), []);
  const v = useData('vendors', () => vendors(), []);
  const c = useData('cost-centres', () => costCentres(), []);
  const inv = useData(finance ? 'invoices' : null, () => invoices(), []);
  const [form, setForm] = useState<{ vendor?: Vendor; centre?: CostCentre } | null>(null);
  const act = useAct(v.reload);
  const reload = async () => { await Promise.all([po.reload(), v.reload(), c.reload(), inv.reload()]); };
  const bills = rows(inv.data);
  const owed = bills.filter((i) => i.status !== 'paid');
  const late = bills.filter((i) => isLate(i));
  const waiting = rows(po.data).filter((o) => o.canDecide).length;
  const close = () => setForm(null);
  const saved = () => void reload();

  return (
    <Page
      title="Procurement"
      description="What the company buys, from whom, and what it costs."
      actions={
        <>
          {finance && (tab === 'invoices' || tab === 'spending') && <Button size="sm" variant="outline" onClick={() => setLedger(true)}><Icon name="account_balance" size={16} /> Ledger export</Button>}
          {finance && (tab === 'orders' || tab === 'invoices') && <Button asChild size="sm" variant="outline"><a href={exportUrl(tab)} download><Icon name="download" size={16} /> Export</a></Button>}
          {ADD[tab] && (tab === 'orders' || finance) && <Button size="sm" onClick={() => setForm({})}><Icon name="add" size={16} /> {ADD[tab]}</Button>}
        </>
      }
    >
      {finance && inv.data && (
        <StatGroup
          stats={[
            { label: 'Waiting for your decision', value: waiting, sub: waiting === 1 ? 'Order' : 'Orders' },
            { label: 'To pay', value: moneyIn(owed.reduce((n, i) => n + i.homeAmountCents, 0), home), sub: plural(owed.length, 'invoice') },
            { label: 'Overdue', value: moneyIn(late.reduce((n, i) => n + i.homeAmountCents, 0), home), sub: plural(late.length, 'invoice') },
            { label: 'Active vendors', value: rows(v.data).filter((x) => x.status === 'active').length },
          ]}
        />
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="orders">Purchase orders</TabsTrigger>
          {finance && <TabsTrigger value="invoices">Invoices</TabsTrigger>}
          <TabsTrigger value="vendors">Vendors</TabsTrigger>
          <TabsTrigger value="centres">Cost centres</TabsTrigger>
          {finance && <TabsTrigger value="spending">Spending</TabsTrigger>}
          {finance && <TabsTrigger value="settings">Settings</TabsTrigger>}
        </TabsList>
        <TabsContent value="orders">
          {po.error && <p role="alert" className="text-sm text-destructive">{po.error}</p>}
          <OrdersTable orders={rows(po.data)} reload={po.reload} empty={po.data && <EmptyState icon="shopping_cart" title="No purchase orders yet" description="Ask for what you need; its cost centre's owner decides." cta={{ label: 'Make your first order', onClick: () => setForm({}) }} />} />
        </TabsContent>
        {finance && (
          <TabsContent value="invoices">
            <InvoicesTable invoices={bills} reload={inv.reload} empty={inv.data && <EmptyState icon="receipt_long" title="No invoices yet" description="Record what vendors send so it is approved and paid on time." cta={{ label: 'Add your first invoice', onClick: () => setForm({}) }} />} />
          </TabsContent>
        )}
        <TabsContent value="vendors">
          <DataList
            label="Vendors"
            rows={rows(v.data)}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.contactEmail} ${x.notes}`}
            filters={[{ key: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'blocked', label: 'Blocked' }], matches: (x, s) => x.status === s }]}
            columns={[
              { key: 'name', header: 'Vendor', sort: (x) => x.name.toLowerCase(), cell: (x) => <Link href={`/operations/procurement/vendors/${x.id}`} className="font-medium text-foreground hover:underline">{x.name}</Link> },
              { key: 'email', header: 'Contact', cell: (x) => (x.contactEmail ? <a href={`mailto:${x.contactEmail}`} className="hover:underline">{x.contactEmail}</a> : '–') },
              { key: 'orders', header: 'Orders', align: 'right', sort: (x) => rows(po.data).filter((o) => o.vendorId === x.id).length, cell: (x) => rows(po.data).filter((o) => o.vendorId === x.id).length },
              { key: 'status', header: 'Status', sort: (x) => x.status, cell: (x) => <StatusBadge status={x.status} /> },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (x) => (
                  <ActionMenu
                    label={`Actions for ${x.name}`}
                    actions={[
                      { label: 'Edit', icon: 'edit', hidden: !finance, onSelect: () => setForm({ vendor: x }) },
                      { label: x.status === 'active' ? 'Block' : 'Unblock', icon: x.status === 'active' ? 'block' : 'check', hidden: !finance, onSelect: () => void act(() => setVendorStatus(x.id, x.status === 'active' ? 'blocked' : 'active')) },
                    ]}
                  />
                ),
              },
            ]}
            empty={v.data && <EmptyState icon="storefront" title="No vendors yet" description="Finance adds the companies you buy from." cta={finance ? { label: 'Add your first vendor', onClick: () => setForm({}) } : undefined} />}
          />
        </TabsContent>
        <TabsContent value="centres">
          <DataList
            label="Cost centres"
            rows={rows(c.data)}
            rowKey={(x) => x.id}
            search={(x) => `${x.code} ${x.name} ${x.ownerName} ${x.departmentName ?? ''}`}
            columns={[
              { key: 'code', header: 'Code', sort: (x) => x.code, cell: (x) => <span className="font-medium text-foreground">{x.code}</span> },
              { key: 'name', header: 'Name', sort: (x) => x.name.toLowerCase(), cell: (x) => x.name },
              { key: 'department', header: 'Department', sort: (x) => x.departmentName ?? null, cell: (x) => x.departmentName ?? '–' },
              { key: 'owner', header: 'Owner', sort: (x) => x.ownerName, cell: (x) => x.ownerName },
              { key: 'budget', header: 'Yearly budget', align: 'right', sort: (x) => x.yearlyBudgetCents ?? null, cell: (x) => (x.yearlyBudgetCents ? moneyIn(x.yearlyBudgetCents, home) : '–') },
              { key: 'status', header: 'Status', cell: (x) => <StatusBadge status={x.active ? 'active' : 'closed'} /> },
              { key: 'actions', header: '', align: 'right', cell: (x) => <ActionMenu label={`Actions for ${x.code}`} actions={[{ label: 'Edit', icon: 'edit', hidden: !finance, onSelect: () => setForm({ centre: x }) }]} /> },
            ]}
            empty={c.data && <EmptyState icon="account_balance" title="No cost centres yet" description="Finance sets up what orders are charged to." cta={finance ? { label: 'Add your first cost centre', onClick: () => setForm({}) } : undefined} />}
          />
        </TabsContent>
        {finance && <TabsContent value="spending"><SpendingView /></TabsContent>}
        {finance && <TabsContent value="settings"><ProcurementSettings /></TabsContent>}
      </Tabs>
      {ledger && <LedgerExport onClose={() => setLedger(false)} />}
      {form && (tab === 'orders' ? <OrderForm onClose={close} onSaved={saved} /> : tab === 'invoices' ? <InvoiceForm onClose={close} onSaved={saved} /> : tab === 'vendors' ? <VendorForm vendor={form.vendor} onClose={close} onSaved={saved} /> : <CostCentreForm centre={form.centre} onClose={close} onSaved={saved} />)}
    </Page>
  );
}
