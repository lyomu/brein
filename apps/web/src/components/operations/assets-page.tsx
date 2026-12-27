'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  DataList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
  FormRow,
  Icon,
  List,
  ListRow,
  Page,
  StatGroup,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { PersonAvatar } from '@/components/people/person-avatar';
import { ActionMenu, plural, rows, StatusBadge, useAct, usePeople, words, type MenuAction } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { assets, giveSeat, licences, placeAsset, seatHolders, takeSeat, type Asset, type Licence } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { AssetForm, AssignAsset, CONDITIONS, ImportAssets, LicenceForm } from './asset-forms';
import { ConditionBadge } from './asset-page';
import { useHomeCurrency, useUrlTab } from './ops-parts';

const TABS = ['assets', 'licences'] as const;
const STATUSES = ['in_use', 'in_stock', 'repair', 'retired'].map((s) => ({ value: s, label: words(s) }));
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA');

/** Where an asset can go next, besides to a person. */
export const placeActions = (a: Asset, place: (status: string) => void): MenuAction[] => [
  { label: a.assignedTo ? 'Take back into stock' : 'Move to stock', icon: 'inventory_2', hidden: a.status === 'in_stock', onSelect: () => place('in_stock') },
  { label: 'Send for repair', icon: 'build', hidden: a.status === 'repair' || a.status === 'retired', onSelect: () => place('repair') },
  { label: 'Retire', icon: 'archive', hidden: a.status === 'retired', onSelect: () => place('retired') },
];

type Open = { what: 'asset' | 'assign' | 'licence' | 'seats' | 'import'; asset?: Asset; licence?: Licence };

/** Operations → Assets: equipment and who has it, and software licences with their seats. */
export function AssetsPage({ tab: initial }: { tab?: string } = {}) {
  const manager = can(useMe(), 'org.manage');
  const [tab, setTab] = useUrlTab(TABS, initial);
  const home = useHomeCurrency();
  const a = useData('assets', () => assets(), []);
  const l = useData('licences', () => licences(), []);
  const [open, setOpen] = useState<Open | null>(null);
  const act = useAct(a.reload);
  const all = rows(a.data);
  const lics = rows(l.data);
  const locations = [...new Set(all.map((x) => x.location).filter(Boolean))].sort();
  const care = all.filter((x) => x.nextMaintenance && x.nextMaintenance <= day(30));
  const renewing = lics.filter((x) => x.renewsOn && x.renewsOn >= day() && x.renewsOn <= day(60));
  const close = () => setOpen(null);
  const seats = open?.what === 'seats' ? lics.find((x) => x.id === open.licence?.id) : undefined;

  return (
    <Page
      title="Assets"
      description={manager ? 'Equipment and software, who has it, and what needs attention.' : 'The equipment and software you have.'}
      actions={manager && (
        <>
          {tab === 'assets' && <Button size="sm" variant="outline" onClick={() => setOpen({ what: 'import' })}><Icon name="upload" size={16} /> Import</Button>}
          <Button size="sm" onClick={() => setOpen({ what: tab === 'assets' ? 'asset' : 'licence' })}><Icon name="add" size={16} /> {tab === 'assets' ? 'New asset' : 'New licence'}</Button>
        </>
      )}
    >
      {manager && all.length + lics.length > 0 && (
        <StatGroup
          stats={[
            { label: 'In use', value: all.filter((x) => x.status === 'in_use').length, sub: `of ${plural(all.length, 'asset')}` },
            { label: 'In stock', value: all.filter((x) => x.status === 'in_stock').length },
            { label: 'Maintenance due', value: care.length, sub: 'In the next 30 days' },
            { label: 'Renewals', value: renewing.length, sub: 'In the next 60 days' },
          ]}
        />
      )}
      <Tabs value={tab} onValueChange={(t) => setTab(t as (typeof TABS)[number])}>
        <TabsList>
          <TabsTrigger value="assets">Assets</TabsTrigger>
          <TabsTrigger value="licences">Licences</TabsTrigger>
        </TabsList>
        <TabsContent value="assets">
          {a.error && <p role="alert" className="text-sm text-destructive">{a.error}</p>}
          <DataList
            label="Assets"
            rows={all}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.tag} ${x.category} ${x.make} ${x.model} ${x.serial} ${x.location} ${x.assignedName ?? ''} ${x.teamName ?? ''}`}
            filters={[
              { key: 'status', label: 'Status', options: STATUSES, matches: (x, s) => x.status === s },
              { key: 'category', label: 'Category', options: [...new Set(all.map((x) => x.category))].sort().map((c) => ({ value: c, label: words(c) })), matches: (x, c) => x.category === c },
              { key: 'condition', label: 'Condition', options: CONDITIONS, matches: (x, c) => x.condition === c },
              ...(locations.length > 1 ? [{ key: 'location', label: 'Location', options: locations.map((l) => ({ value: l, label: l })), matches: (x: Asset, l: string) => x.location === l }] : []),
              { key: 'care', label: 'Maintenance', options: [{ value: 'due', label: 'Due in 30 days' }, { value: 'late', label: 'Overdue' }], matches: (x, c) => !!x.nextMaintenance && (c === 'late' ? x.nextMaintenance < day() : x.nextMaintenance <= day(30)) },
            ]}
            columns={[
              { key: 'name', header: 'Asset', sort: (x) => x.name.toLowerCase(), cell: (x) => <><Link href={`/operations/assets/${x.id}`} className="block font-medium text-foreground hover:underline">{x.name}</Link><span className="block text-xs text-muted-foreground">{[x.tag, [x.make, x.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span></> },
              { key: 'category', header: 'Category', sort: (x) => x.category.toLowerCase(), cell: (x) => words(x.category) },
              {
                key: 'who',
                header: 'With',
                sort: (x) => x.assignedName ?? x.teamName ?? null,
                cell: (x) => (x.assignedTo && x.assignedName ? <span className="flex items-center gap-2"><PersonAvatar membershipId={x.assignedTo} name={x.assignedName} size="sm" />{x.assignedName}</span>
                  : x.teamName ? <span className="flex items-center gap-2"><Icon name="groups" size={18} className="text-muted-foreground" />{x.teamName}</span> : '–'),
              },
              { key: 'status', header: 'Status', sort: (x) => x.status, cell: (x) => <span className="flex flex-wrap gap-1"><StatusBadge status={x.status} />{x.condition !== 'good' && x.condition !== 'new' && <ConditionBadge condition={x.condition} />}</span> },
              { key: 'care', header: 'Next maintenance', sort: (x) => x.nextMaintenance ?? null, cell: (x) => (x.nextMaintenance ? <span className={x.nextMaintenance < day() ? 'font-medium text-destructive' : undefined}>{shortDate(x.nextMaintenance)}{x.nextMaintenance < day() && ', overdue'}</span> : '–') },
              ...(manager
                ? [{
                    key: 'actions',
                    header: '',
                    align: 'right' as const,
                    cell: (x: Asset) => (
                      <ActionMenu
                        label={`Actions for ${x.name}`}
                        actions={[
                          { label: x.assignedTo || x.teamId ? 'Give to someone else' : 'Assign', icon: 'person_add', hidden: x.status === 'retired', onSelect: () => setOpen({ what: 'assign', asset: x }) },
                          { label: 'Edit', icon: 'edit', onSelect: () => setOpen({ what: 'asset', asset: x }) },
                          ...placeActions(x, (status) => void act(() => placeAsset(x.id, { status }))),
                        ]}
                      />
                    ),
                  }]
                : []),
            ]}
            empty={a.data && <EmptyState icon="inventory_2" title={manager ? 'No assets yet' : 'Nothing assigned to you'} description={manager ? 'Record laptops, phones and anything else you hand out.' : 'Equipment given to you shows up here.'} cta={manager ? { label: 'Add your first asset', onClick: () => setOpen({ what: 'asset' }) } : undefined} />}
          />
        </TabsContent>
        <TabsContent value="licences">
          {l.error && <p role="alert" className="text-sm text-destructive">{l.error}</p>}
          <DataList
            label="Licences"
            rows={lics}
            rowKey={(x) => x.id}
            search={(x) => `${x.name} ${x.vendor}`}
            columns={[
              { key: 'name', header: 'Licence', sort: (x) => x.name.toLowerCase(), cell: (x) => <><Link href={`/operations/licences/${x.id}`} className="block font-medium text-foreground hover:underline">{x.name}</Link>{x.vendor && <span className="block text-xs text-muted-foreground">{x.vendor}</span>}</> },
              { key: 'seats', header: 'Seats', sort: (x) => x.seatsUsed / x.seats, cell: (x) => <span className="flex flex-wrap items-center gap-2">{x.seatsUsed} of {x.seats} used{x.seatsUsed >= x.seats && <Badge variant="warning">Full</Badge>}{x.mine && <Badge variant="info">You have one</Badge>}</span> },
              { key: 'renews', header: 'Renews or ends', sort: (x) => x.renewsOn ?? null, cell: (x) => (x.renewsOn ? <span className={x.renewsOn < day() ? 'font-medium text-destructive' : undefined}>{x.renewal === 'expires' ? 'Expires ' : ''}{shortDate(x.renewsOn)}{x.renewsOn < day() && ', passed'}</span> : '–') },
              ...(manager
                ? [
                    { key: 'cost', header: 'A year', align: 'right' as const, sort: (x: Licence) => x.yearlyCostCents ?? null, cell: (x: Licence) => (x.yearlyCostCents == null ? '–' : <>{moneyIn(x.yearlyCostCents, home)}{x.billing === 'one_off' && <span className="block text-xs text-muted-foreground">once</span>}</>) },
                    {
                      key: 'actions',
                      header: '',
                      align: 'right' as const,
                      cell: (x: Licence) => (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" aria-label={`Seats of ${x.name}`} onClick={() => setOpen({ what: 'seats', licence: x })}>Seats</Button>
                          <ActionMenu label={`Actions for ${x.name}`} actions={[{ label: 'Edit', icon: 'edit', onSelect: () => setOpen({ what: 'licence', licence: x }) }]} />
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
            empty={l.data && <EmptyState icon="key" title={manager ? 'No licences yet' : 'No licences assigned to you'} description={manager ? 'Keep track of seats and renewal dates.' : 'Software you have a seat for shows up here.'} cta={manager ? { label: 'Add your first licence', onClick: () => setOpen({ what: 'licence' }) } : undefined} />}
          />
        </TabsContent>
      </Tabs>
      {open?.what === 'asset' && <AssetForm asset={open.asset} categories={[...new Set(all.map((x) => x.category))]} knownIds={all.map((x) => x.id)} onClose={close} onSaved={() => void a.reload()} />}
      {open?.what === 'import' && <ImportAssets onClose={close} onSaved={() => void a.reload()} />}
      {open?.what === 'assign' && open.asset && <AssignAsset asset={open.asset} onClose={close} onSaved={() => void a.reload()} />}
      {open?.what === 'licence' && <LicenceForm licence={open.licence} currency={home} onClose={close} onSaved={() => void l.reload()} />}
      {seats && <Seats licence={seats} reload={l.reload} onClose={close} />}
    </Page>
  );
}

function Seats({ licence, reload, onClose }: { licence: Licence; reload: () => Promise<void>; onClose: () => void }) {
  const h = useData(`seats-${licence.id}`, () => seatHolders(licence.id), []);
  const people = usePeople();
  const act = useAct(h.reload, reload);
  const [who, setWho] = useState('');
  const holders = rows(h.data);
  const free = licence.seats - licence.seatsUsed;
  const options = people.options.filter((p) => !holders.some((x) => x.personId === p.value));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Seats of {licence.name}</DialogTitle>
          <DialogDescription>{free > 0 ? `${plural(free, 'seat')} free of ${licence.seats}.` : `All ${licence.seats} seats are in use.`}</DialogDescription>
        </DialogHeader>
        {free > 0 && (
          <FormRow>
            <Field id="seat-who" label="Give a seat to" className="flex-1">
              <PersonSelect id="seat-who" value={who} onChange={setWho} people={options.map((o) => ({ membershipId: o.value, name: o.label }))} placeholder="Choose a person" />
            </Field>
            <Button disabled={!who} onClick={() => { void act(() => giveSeat(licence.id, who)); setWho(''); }}>Give seat</Button>
          </FormRow>
        )}
        {h.error && <p role="alert" className="text-sm text-destructive">{h.error}</p>}
        {h.data && holders.length === 0 && <p className="text-sm text-muted-foreground">Nobody has a seat yet.</p>}
        {holders.length > 0 && (
          <List>
            {holders.map((x) => (
              <ListRow
                key={x.personId}
                leading={<PersonAvatar membershipId={x.personId} name={x.name} size="sm" />}
                title={x.name}
                actions={<Button size="sm" variant="ghost" aria-label={`Take back the seat of ${x.name}`} onClick={() => void act(() => takeSeat(licence.id, x.personId))}>Take back</Button>}
              />
            ))}
          </List>
        )}
      </DialogContent>
    </Dialog>
  );
}
