'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Icon, List, ListRow, Page, Section, type BadgeVariant } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { ActionMenu, Facts, plural, RecordLayout, StatusBadge, useAct, words } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { listFiles, recordFileUrl } from '@/lib/files';
import { moneyIn, toCents } from '@/lib/money';
import { addMaintenance, cancelMaintenance, getAsset, maintenanceDone, placeAsset, type AssetDetail } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { AssetForm, AssignAsset, ConditionForm } from './asset-forms';
import { placeActions } from './assets-page';
import { useHomeCurrency } from './ops-parts';

type Maintenance = AssetDetail['maintenance'][number];
type Event = AssetDetail['history'][number];

const today = () => new Date().toLocaleDateString('en-CA');

const CONDITION_TONE: Record<string, BadgeVariant> = { new: 'info', good: 'success', fair: 'warning', poor: 'warning', broken: 'danger' };

export const ConditionBadge = ({ condition }: { condition: string }) => <Badge variant={CONDITION_TONE[condition] ?? 'neutral'}>{words(condition)}</Badge>;

/** Who an event was about: a person, a team, or someone who has since left. */
const whom = (e: Event) => e.personName ?? (e.teamName ? `the ${e.teamName} team` : 'someone who has left');

/** One line of an asset's history, in words. */
const said = (e: Event) => {
  if (e.kind === 'condition') {
    const [to, ...why] = e.detail.split('\n');
    return `Condition now ${words(to ?? '').toLowerCase()}${why.length ? `: ${why.join(' ')}` : ''}`;
  }
  return e.kind === 'added' ? (e.detail ? `Added from ${e.detail}` : 'Added')
    : e.kind === 'assigned' ? `Given to ${whom(e)}`
    : e.kind === 'returned' ? `Returned by ${whom(e)}`
    : e.kind === 'status' ? `Now ${words(e.detail).toLowerCase()}`
    : e.kind === 'maintenance' ? `Maintenance done: ${e.detail}`
    : 'Details changed';
};

/** How long ago a day was, in years and months: "2 years 3 months". */
export function ageOf(day: string, now = new Date()) {
  const d = new Date(`${day}T00:00:00`);
  let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0);
  if (months < 1) return 'Under a month';
  const years = Math.floor(months / 12);
  months %= 12;
  return [years && plural(years, 'year'), months && plural(months, 'month')].filter(Boolean).join(' ');
}

/** Whole days from today to a day; negative when it has passed. */
const daysTo = (day: string) => Math.round((new Date(`${day}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86_400_000);

/** One asset: who has it, what care it needs, and everywhere it has been. */
export function AssetPage({ id }: { id: string }) {
  const home = useHomeCurrency();
  const manager = can(useMe(), 'org.manage');
  const d = useData(`asset-${id}`, () => getAsset(id), null as AssetDetail | null);
  const act = useAct(d.reload);
  const [open, setOpen] = useState<'edit' | 'assign' | 'condition' | 'plan' | Maintenance | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);
  const files = useData(`asset-photo-${id}-${filesVersion}`, () => listFiles('asset', id), []);
  const crumb = <Link href="/operations/assets" className="hover:underline">Assets</Link>;
  if (!d.data) return <Page title={d.error ? 'Asset' : 'Loading…'} breadcrumb={crumb}>{d.error && <p role="alert" className="text-sm text-destructive">{d.error}</p>}</Page>;

  const { asset: a, maintenance, history } = d.data;
  const planned = maintenance.filter((m) => !m.doneOn);
  const done = maintenance.filter((m) => m.doneOn);
  const close = () => setOpen(null);
  const saved = () => { void d.reload(); setFilesVersion((n) => n + 1); };
  const photo = (Array.isArray(files.data) ? files.data : []).find((f) => f.contentType.startsWith('image/'));
  const holder = a.assignedName ?? (a.teamName && `${a.teamName} (team)`);
  const since = (a.assignedTo || a.teamId) ? history.find((e) => e.kind === 'assigned')?.createdAt : undefined;
  const upkeep = done.reduce((sum, m) => sum + (m.costCents ?? 0), 0);
  const warrantyLeft = a.warrantyUntil ? daysTo(a.warrantyUntil) : null;
  const makeModel = [a.make, a.model].filter(Boolean).join(' ');

  return (
    <Page
      title={a.name}
      breadcrumb={crumb}
      description={[a.tag, makeModel].filter(Boolean).join(' · ')}
      actions={manager && (
        <>
          {a.status !== 'retired' && <Button size="sm" onClick={() => setOpen('assign')}>{a.assignedTo || a.teamId ? 'Give to someone else' : 'Assign'}</Button>}
          <Button size="sm" variant="outline" onClick={() => setOpen('condition')}>Change condition</Button>
          <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>
          <ActionMenu label="Asset actions" actions={placeActions(a, (status) => void act(() => placeAsset(id, { status })))} />
        </>
      )}
    >
      <RecordLayout
        aside={
          <>
            {photo && (
              <a href={recordFileUrl(photo.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element -- a stored file, served by the API */}
                <img src={recordFileUrl(photo.id)} alt={`Photo of ${a.name}`} className="aspect-[4/3] w-full bg-muted object-cover" />
              </a>
            )}
            <Section title="Where it is" size="card">
              <Facts
                items={[
                  { label: 'Status', value: <StatusBadge status={a.status} /> },
                  { label: 'Condition', value: <ConditionBadge condition={a.condition} /> },
                  { label: 'With', value: holder ?? 'Nobody' },
                  { label: 'Since', value: since && shortDate(since) },
                  { label: 'Location', value: a.location },
                ]}
              />
            </Section>
            <Section title="What it is" size="card">
              <Facts
                items={[
                  { label: 'Category', value: words(a.category) },
                  { label: 'Make', value: a.make },
                  { label: 'Model', value: a.model },
                  { label: 'Serial number', value: a.serial && <span className="font-mono text-xs">{a.serial}</span> },
                  { label: 'Tag', value: a.tag },
                ]}
              />
            </Section>
            <Section title="Purchase" size="card">
              <Facts
                items={[
                  { label: 'Bought on', value: a.purchasedOn && `${shortDate(a.purchasedOn)} (${ageOf(a.purchasedOn).toLowerCase()} ago)` },
                  { label: 'Cost', value: a.costCents != null && moneyIn(a.costCents, home) },
                  { label: 'Supplier', value: a.supplier },
                  { label: 'Order', value: a.orderId && a.orderNumber != null && <Link href={`/operations/procurement/orders/${a.orderId}`} className="hover:underline">PO-{a.orderNumber}</Link> },
                  {
                    label: 'Warranty',
                    value: a.warrantyUntil && warrantyLeft != null && (
                      <span className={warrantyLeft < 0 ? 'text-muted-foreground' : warrantyLeft <= 30 ? 'font-medium text-warning-subtle-foreground' : undefined}>
                        {warrantyLeft < 0 ? `Ended ${shortDate(a.warrantyUntil)}` : `Until ${shortDate(a.warrantyUntil)}, ${plural(warrantyLeft, 'day')} left`}
                      </span>
                    ),
                  },
                  { label: 'Cost to own', value: (a.costCents != null || upkeep > 0) && <>{moneyIn((a.costCents ?? 0) + upkeep, home)}{upkeep > 0 && <span className="block text-xs text-muted-foreground">incl. {moneyIn(upkeep, home)} maintenance</span>}</> },
                ]}
              />
            </Section>
            {a.notes && <Section title="Notes" size="card"><FormattedText text={a.notes} /></Section>}
            <RecordFiles key={filesVersion} type="asset" id={id} canEdit={manager} />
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
      {open === 'condition' && <ConditionForm asset={a} onClose={close} onSaved={saved} />}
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
