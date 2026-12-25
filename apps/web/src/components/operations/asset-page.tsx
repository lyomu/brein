'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Icon, List, ListRow, Page, Section } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { ActionMenu, Facts, plural, RecordLayout, StatusBadge, useAct, words } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { moneyIn, toCents } from '@/lib/money';
import { addMaintenance, cancelMaintenance, getAsset, maintenanceDone, placeAsset, type AssetDetail } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { AssetForm, AssignAsset } from './asset-forms';
import { placeActions } from './assets-page';
import { useHomeCurrency } from './ops-parts';

type Maintenance = AssetDetail['maintenance'][number];
type Event = AssetDetail['history'][number];

const today = () => new Date().toLocaleDateString('en-CA');

/** One line of an asset's history, in words. */
const said = (e: Event) =>
  e.kind === 'added' ? 'Added'
  : e.kind === 'assigned' ? `Given to ${e.personName ?? 'someone who has left'}`
  : e.kind === 'returned' ? `Returned by ${e.personName ?? 'someone who has left'}`
  : e.kind === 'status' ? `Now ${words(e.detail).toLowerCase()}`
  : e.kind === 'maintenance' ? `Maintenance done: ${e.detail}`
  : 'Details changed';

/** One asset: who has it, what care it needs, and everywhere it has been. */
export function AssetPage({ id }: { id: string }) {
  const home = useHomeCurrency();
  const manager = can(useMe(), 'org.manage');
  const d = useData(`asset-${id}`, () => getAsset(id), null as AssetDetail | null);
  const act = useAct(d.reload);
  const [open, setOpen] = useState<'edit' | 'assign' | 'plan' | Maintenance | null>(null);
  const crumb = <Link href="/operations/assets" className="hover:underline">Assets</Link>;
  if (!d.data) return <Page title={d.error ? 'Asset' : 'Loading…'} breadcrumb={crumb}>{d.error && <p role="alert" className="text-sm text-destructive">{d.error}</p>}</Page>;

  const { asset: a, maintenance, history } = d.data;
  const planned = maintenance.filter((m) => !m.doneOn);
  const done = maintenance.filter((m) => m.doneOn);
  const close = () => setOpen(null);
  const saved = () => void d.reload();

  return (
    <Page
      title={a.name}
      breadcrumb={crumb}
      description={a.tag}
      actions={manager && (
        <>
          {a.status !== 'retired' && <Button size="sm" onClick={() => setOpen('assign')}>{a.assignedTo ? 'Give to someone else' : 'Assign'}</Button>}
          <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>
          <ActionMenu label="Asset actions" actions={placeActions(a, (status) => void act(() => placeAsset(id, { status })))} />
        </>
      )}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Status', value: <StatusBadge status={a.status} /> },
                  { label: 'With', value: a.assignedName ?? 'Nobody' },
                  { label: 'Category', value: words(a.category) },
                  { label: 'Bought on', value: shortDate(a.purchasedOn) },
                  { label: 'Cost', value: a.costCents != null && moneyIn(a.costCents, home) },
                  { label: 'Warranty', value: a.warrantyUntil && `${a.warrantyUntil < today() ? 'Ended' : 'Until'} ${shortDate(a.warrantyUntil)}` },
                ]}
              />
            </Section>
            {a.notes && <Section title="Notes" size="card"><FormattedText text={a.notes} /></Section>}
            <RecordFiles type="asset" id={id} canEdit={manager} />
          </>
        }
      >
        <Section title="Maintenance" actions={manager && a.status !== 'retired' && <Button size="sm" variant="outline" onClick={() => setOpen('plan')}><Icon name="add" size={16} /> Plan maintenance</Button>}>
          {planned.length === 0 && <p className="text-sm text-muted-foreground">Nothing planned.</p>}
          {planned.length > 0 && (
            <List>
              {planned.map((m) => (
                <ListRow
                  key={m.id}
                  leading={<Icon name="build" size={18} className="text-muted-foreground" />}
                  title={m.title}
                  detail={m.everyMonths ? `Repeats every ${plural(m.everyMonths, 'month')}` : 'Once'}
                  meta={<span className={m.dueOn < today() ? 'font-medium text-destructive' : undefined}>Due {shortDate(m.dueOn)}{m.dueOn < today() && ', overdue'}</span>}
                  actions={manager && (
                    <>
                      <Button size="sm" variant="outline" aria-label={`Mark ${m.title} done`} onClick={() => setOpen(m)}>Mark done</Button>
                      <ActionMenu label={`Actions for ${m.title}`} actions={[{ label: 'Cancel', icon: 'delete', onSelect: () => { if (window.confirm(`Cancel “${m.title}”?`)) void act(() => cancelMaintenance(id, m.id)); } }]} />
                    </>
                  )}
                />
              ))}
            </List>
          )}
        </Section>
        {done.length > 0 && (
          <Section title="Done">
            <List>
              {done.map((m) => <ListRow key={m.id} leading={<Icon name="check" size={18} className="text-muted-foreground" />} title={m.title} detail={m.note || undefined} meta={<>{m.costCents != null && <span>{moneyIn(m.costCents, home)}</span>}<span>{shortDate(m.doneOn)}</span></>} />)}
            </List>
          </Section>
        )}
        <Section title="History">
          {history.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
          {history.length > 0 && <List>
            {history.map((e) => <ListRow key={e.id} title={said(e)} detail={e.actorName && `by ${e.actorName}`} meta={<time dateTime={e.createdAt}>{shortDate(e.createdAt)}</time>} />)}
          </List>}
        </Section>
      </RecordLayout>
      {open === 'edit' && <AssetForm asset={a} onClose={close} onSaved={saved} />}
      {open === 'assign' && <AssignAsset asset={a} onClose={close} onSaved={saved} />}
      {open === 'plan' && (
        <RecordForm
          title="Plan maintenance"
          description="Managers are reminded when it is due."
          submitLabel="Plan"
          fields={[
            { key: 'title', label: 'What needs doing', required: true, maxLength: 160 },
            { key: 'dueOn', label: 'Due', type: 'date', required: true, half: true },
            { key: 'everyMonths', label: 'Repeat every (months)', type: 'number', min: 1, max: 120, half: true },
          ]}
          onSubmit={async (v) => { await addMaintenance(id, { title: v.title, dueOn: v.dueOn, everyMonths: v.everyMonths ? Number(v.everyMonths) : null }); await d.reload(); }}
          onClose={close}
        />
      )}
      {open && typeof open === 'object' && (
        <RecordForm
          title={`${open.title}: done`}
          description={open.everyMonths ? `The next one is planned ${plural(open.everyMonths, 'month')} later.` : undefined}
          submitLabel="Mark done"
          initial={{ doneOn: today() }}
          fields={[
            { key: 'doneOn', label: 'Done on', type: 'date', required: true, half: true },
            { key: 'cost', label: 'Cost', type: 'money', half: true },
            { key: 'note', label: 'Note', type: 'textarea', maxLength: 1000 },
          ]}
          onSubmit={async (v) => { await maintenanceDone(id, open.id, { doneOn: v.doneOn, costCents: toCents(v.cost), note: v.note }); await d.reload(); }}
          onClose={close}
        />
      )}
    </Page>
  );
}
