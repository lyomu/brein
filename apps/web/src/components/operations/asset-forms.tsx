'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  List,
  ListRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { plural, usePeople, useTeams, words } from '@/components/records/parts';
import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import { errorMessage } from '@/lib/api';
import { orders, type PurchaseOrder } from '@/lib/business';
import { addFile } from '@/lib/files';
import { fromCents, moneyIn, toCents } from '@/lib/money';
import {
  addAsset,
  assetImportTemplateUrl,
  importAssets,
  nextAssetTag,
  placeAsset,
  saveLicence,
  setAssetCondition,
  updateAsset,
  type Asset,
  type AssetImportResult,
  type Licence,
} from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

type Close = { onClose: () => void; onSaved: () => void };

export const CONDITIONS = ['new', 'good', 'fair', 'poor', 'broken'].map((c) => ({ value: c, label: words(c) }));
const CATEGORIES = ['laptop', 'phone', 'tablet', 'monitor', 'accessory', 'furniture', 'vehicle', 'tool', 'device'];

/** "p:<id>" for a person, "t:<id>" for a team, "" for nobody. */
const holderOf = (v: string) => (v.startsWith('p:') ? { personId: v.slice(2) } : v.startsWith('t:') ? { teamId: v.slice(2) } : {});

/** People then teams, for handing something over. */
function useHolders() {
  const people = usePeople();
  const teams = useTeams();
  return [...people.options.map((p) => ({ value: `p:${p.value}`, label: p.label })), ...teams.map((t) => ({ value: `t:${t.value}`, label: `Team: ${t.label}` }))];
}

function Group({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <legend className="col-span-2 float-left mb-1 w-full text-sm font-semibold text-foreground">{legend}</legend>
      {children}
    </fieldset>
  );
}

const optional = (label: string) => <>{label} <span className="font-normal text-muted-foreground">(optional)</span></>;

/**
 * Adds or edits an asset: what it is, where it is and who has it, how it was bought, notes and a photo.
 * Only the name and category are needed; the tag is suggested.
 */
export function AssetForm({ asset, categories = [], knownIds = [], onClose, onSaved }: Close & { asset?: Asset; categories?: string[]; knownIds?: string[] }) {
  const me = useMe();
  const finance = can(me, 'finance.manage');
  const holders = useHolders();
  const next = useData(asset ? null : 'asset-next-tag', () => nextAssetTag(), null as { tag: string } | null);
  const po = useData(finance && !asset ? 'orders' : null, () => orders(), [] as PurchaseOrder[]);
  const [v, setV] = useState(() => ({
    name: asset?.name ?? '',
    tag: asset?.tag ?? '',
    category: asset?.category ?? '',
    make: asset?.make ?? '',
    model: asset?.model ?? '',
    serial: asset?.serial ?? '',
    condition: asset?.condition ?? 'new',
    location: asset?.location ?? '',
    holder: '',
    purchasedOn: asset?.purchasedOn ?? '',
    cost: fromCents(asset?.costCents),
    supplier: asset?.supplier ?? '',
    warrantyUntil: asset?.warrantyUntil ?? '',
    order: '',
    notes: asset?.notes ?? '',
  }));
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tagTouched = useRef(false);
  type Key = keyof typeof v;
  const set = (k: Key) => (x: string) => setV((s) => ({ ...s, [k]: x }));
  const text = (k: Key) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k)(e.target.value);

  // The suggested tag fills in once it arrives, unless one has been typed.
  useEffect(() => {
    if (next.data && !tagTouched.current) setV((s) => (s.tag ? s : { ...s, tag: next.data!.tag }));
  }, [next.data]);

  const received = (Array.isArray(po.data) ? po.data : []).filter((o) => o.status === 'received' || o.status === 'closed');
  const fromOrder = (id: string) => {
    set('order')(id);
    const o = received.find((x) => x.id === id);
    if (!o) return;
    setV((s) => ({ ...s, order: id, supplier: s.supplier || o.vendorName, purchasedOn: s.purchasedOn || o.requestedOn, cost: s.cost || fromCents(o.amountCents) }));
  };
  const allCategories = [...new Set([...CATEGORIES, ...categories])].sort();
  const missing = !v.name.trim() || !v.category.trim();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    const t = (k: Key) => v[k].trim();
    const body = {
      name: t('name'), tag: t('tag') || null, category: t('category'), make: t('make'), model: t('model'), serial: t('serial'), condition: v.condition, location: t('location'),
      supplier: t('supplier'), purchasedOn: v.purchasedOn || null, costCents: toCents(v.cost), warrantyUntil: v.warrantyUntil || null, notes: t('notes'),
    };
    try {
      let id = asset?.id;
      if (asset) await updateAsset(asset.id, body);
      else {
        const list = (await addAsset({ ...body, ...holderOf(v.holder) })) as Asset[] | undefined;
        const known = new Set(knownIds);
        id = (Array.isArray(list) ? list : []).find((x) => !known.has(x.id))?.id;
      }
      // The asset is saved by now: a photo that can't be stored is said on its own, so saving again can't add it twice.
      if (photo && id) {
        try {
          await addFile('asset', id, photo);
        } catch (err) {
          toast.error(`Saved, but the photo wasn't added: ${errorMessage(err)} Add it from the asset's files.`);
        }
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{asset ? `Edit ${asset.name}` : 'New asset'}</DialogTitle>
            <DialogDescription>{asset ? 'Change what is recorded about it.' : 'Only the name and category are needed; fill in the rest as you know it.'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-4">
            <Group legend="What it is">
              <Field id="af-name" label="Name" className="col-span-2">
                <Input id="af-name" autoFocus required maxLength={120} placeholder="MacBook Pro 14" value={v.name} onChange={text('name')} />
              </Field>
              <Field id="af-category" label="Category" hint="Pick one or type your own." className="col-span-2 sm:col-span-1">
                <Input id="af-category" required list="af-categories" maxLength={40} placeholder="laptop" value={v.category} onChange={text('category')} />
                <datalist id="af-categories">{allCategories.map((c) => <option key={c} value={c} />)}</datalist>
              </Field>
              <Field id="af-tag" label={optional('Tag')} hint={asset ? undefined : 'Suggested; change it if you label things your own way.'} className="col-span-2 sm:col-span-1">
                <Input id="af-tag" maxLength={40} value={v.tag} onChange={(e) => { tagTouched.current = true; set('tag')(e.target.value); }} />
              </Field>
              <Field id="af-make" label={optional('Make')} className="col-span-2 sm:col-span-1">
                <Input id="af-make" maxLength={80} placeholder="Apple" value={v.make} onChange={text('make')} />
              </Field>
              <Field id="af-model" label={optional('Model')} className="col-span-2 sm:col-span-1">
                <Input id="af-model" maxLength={80} value={v.model} onChange={text('model')} />
              </Field>
              <Field id="af-serial" label={optional('Serial number')} className="col-span-2">
                <Input id="af-serial" maxLength={80} value={v.serial} onChange={text('serial')} />
              </Field>
            </Group>
            <Group legend="Where it is">
              {!asset && (
                <Field id="af-condition" label="Condition" className="col-span-2 sm:col-span-1">
                  <Dropdown id="af-condition" value={v.condition} onChange={set('condition')} options={CONDITIONS} />
                </Field>
              )}
              <Field id="af-location" label={optional('Location')} className={asset ? 'col-span-2' : 'col-span-2 sm:col-span-1'}>
                <Input id="af-location" maxLength={120} placeholder="London office" value={v.location} onChange={text('location')} />
              </Field>
              {!asset && (
                <Field id="af-holder" label="Give it to" className="col-span-2">
                  <Dropdown id="af-holder" value={v.holder} onChange={set('holder')} options={[{ value: '', label: 'Nobody yet: keep it in stock' }, ...holders]} />
                </Field>
              )}
            </Group>
            <Group legend="Purchase">
              {!asset && finance && received.length > 0 && (
                <Field id="af-order" label={optional('Fill in from an order')} className="col-span-2">
                  <Dropdown
                    id="af-order"
                    value={v.order}
                    onChange={fromOrder}
                    options={[{ value: '', label: 'Choose a received order' }, ...received.map((o) => ({ value: o.id, label: `${o.reference} · ${o.vendorName} · ${o.description}` }))]}
                  />
                </Field>
              )}
              <Field id="af-bought" label={optional('Bought on')} className="col-span-2 sm:col-span-1">
                <Input id="af-bought" type="date" value={v.purchasedOn} onChange={text('purchasedOn')} />
              </Field>
              <Field id="af-cost" label={optional('Cost')} className="col-span-2 sm:col-span-1">
                <Input id="af-cost" type="number" step="0.01" min={0} value={v.cost} onChange={text('cost')} />
              </Field>
              <Field id="af-supplier" label={optional('Supplier')} className="col-span-2 sm:col-span-1">
                <Input id="af-supplier" maxLength={120} value={v.supplier} onChange={text('supplier')} />
              </Field>
              <Field id="af-warranty" label={optional('Warranty until')} className="col-span-2 sm:col-span-1">
                <Input id="af-warranty" type="date" min={v.purchasedOn || undefined} value={v.warrantyUntil} onChange={text('warrantyUntil')} />
              </Field>
            </Group>
            <Group legend="Notes and photo">
              <Field id="af-notes" label={optional('Notes')} className="col-span-2">
                <Textarea id="af-notes" rows={3} maxLength={5000} value={v.notes} onChange={text('notes')} />
              </Field>
              <Field id="af-photo" label={optional(asset ? 'Add a photo' : 'Photo')} hint="It is kept with the asset's files." className="col-span-2">
                <Input id="af-photo" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
              </Field>
            </Group>
            <FormError message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || missing}>{asset ? 'Save' : 'Add asset'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Gives an asset to a person or a team. */
export function AssignAsset({ asset, onClose, onSaved }: Close & { asset: Asset }) {
  const holders = useHolders();
  const now = asset.assignedTo ? `p:${asset.assignedTo}` : asset.teamId ? `t:${asset.teamId}` : '';
  const holder = asset.assignedName ?? (asset.teamName && `the ${asset.teamName} team`);
  return (
    <RecordForm
      title={`Give ${asset.name} to someone`}
      description={holder ? `${holder.charAt(0).toUpperCase()}${holder.slice(1)} has it now.` : undefined}
      submitLabel="Assign"
      fields={[{ key: 'holder', label: 'Person or team', type: 'select', required: true, options: holders.filter((h) => h.value !== now) }]}
      onSubmit={async (v) => { await placeAsset(asset.id, holderOf(v.holder ?? '')); onSaved(); }}
      onClose={onClose}
    />
  );
}

/** Records what state an asset is in, and why. */
export function ConditionForm({ asset, onClose, onSaved }: Close & { asset: Asset }) {
  return (
    <RecordForm
      title={`Condition of ${asset.name}`}
      description="The change is kept in its history."
      submitLabel="Save"
      initial={{ condition: asset.condition }}
      fields={[
        { key: 'condition', label: 'Condition', type: 'select', required: true, options: CONDITIONS },
        { key: 'note', label: 'What happened', type: 'textarea', maxLength: 400, placeholder: 'Scratched lid, battery holds two hours' },
      ]}
      onSubmit={async (v) => { await setAssetCondition(asset.id, v.condition ?? 'good', v.note || undefined); onSaved(); }}
      onClose={onClose}
    />
  );
}

const BILLING = [{ value: 'yearly', label: 'Yearly' }, { value: 'monthly', label: 'Monthly' }, { value: 'one_off', label: 'Once' }];

/** What a licence costs a year, as the server works it out: per seat times seats, twelve times a month. */
export function yearlyCost(costCents: number, seats: number, billing: string, perSeat: boolean) {
  const base = perSeat ? costCents * seats : costCents;
  return billing === 'monthly' ? base * 12 : base;
}

export function LicenceForm({ licence, currency, onClose, onSaved }: Close & { licence?: Licence; currency?: string }) {
  return (
    <RecordForm
      title={licence ? 'Edit licence' : 'New licence'}
      description="Managers are reminded 30 days before it renews or expires."
      submitLabel={licence ? 'Save' : 'Add licence'}
      initial={{
        name: licence?.name ?? '', vendor: licence?.vendor ?? '', seats: licence ? String(licence.seats) : '', cost: fromCents(licence?.costCents),
        billing: licence?.billing ?? 'yearly', per: licence?.costPerSeat ? 'seat' : 'all', renewal: licence?.renewal ?? 'renews', renewsOn: licence?.renewsOn ?? '', notes: licence?.notes ?? '',
      }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'vendor', label: 'Vendor', maxLength: 120 },
        { key: 'seats', label: 'Seats', type: 'number', required: true, min: Math.max(1, licence?.seatsUsed ?? 1), max: 100000, half: true },
        { key: 'cost', label: 'Cost', type: 'money', half: true },
        { key: 'billing', label: 'Billed', type: 'select', required: true, options: BILLING, half: true },
        { key: 'per', label: 'The cost is', type: 'select', required: true, options: [{ value: 'all', label: 'For all seats' }, { value: 'seat', label: 'Per seat' }], half: true },
        { key: 'renewal', label: 'At the end', type: 'select', required: true, options: [{ value: 'renews', label: 'It renews' }, { value: 'expires', label: 'It expires' }], half: true },
        { key: 'renewsOn', label: 'On', type: 'date', half: true },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 } as FormFieldSpec,
      ]}
      summary={(v) => {
        const cents = toCents(v.cost);
        if (cents == null || !v.seats) return null;
        const year = yearlyCost(cents, Number(v.seats), v.billing ?? 'yearly', v.per === 'seat');
        return <p className="text-sm text-muted-foreground">{v.billing === 'one_off' ? 'Costs' : 'About'} {moneyIn(year, currency)}{v.billing === 'one_off' ? ' once' : ' a year'}.</p>;
      }}
      onSubmit={async (v) => {
        await saveLicence(licence?.id ?? null, {
          name: v.name, vendor: v.vendor, seats: Number(v.seats), renewsOn: v.renewsOn || null, costCents: toCents(v.cost), notes: v.notes,
          billing: v.billing ?? 'yearly', costPerSeat: v.per === 'seat', renewal: v.renewal,
        });
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

/** Adds assets from a spreadsheet: every line is checked first, and nothing is added while one has a problem. */
export function ImportAssets({ onClose, onSaved }: Close) {
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<AssetImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problems = result?.rows.filter((r) => !r.ok) ?? [];

  async function run(check: boolean) {
    if (csv == null) return;
    setBusy(true);
    setError(null);
    try {
      const r = await importAssets(csv, check);
      setResult(r);
      if (r.saved) onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import assets</DialogTitle>
          <DialogDescription>
            A CSV file with a header line; only name is needed. <a href={assetImportTemplateUrl()} download className="font-medium text-primary hover:underline">Download the template</a> to see every column.
          </DialogDescription>
        </DialogHeader>
        {result?.saved ? (
          <p role="status" className="text-sm">Added {plural(result.created, 'asset')}.</p>
        ) : (
          <div className="space-y-4">
            <Field id="import-file" label="File" hint="Up to 1,000 assets. Dates like 2026-03-31; people by their email.">
              <Input
                id="import-file"
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  setResult(null);
                  setFileName(f?.name ?? '');
                  setCsv(f ? await f.text() : null);
                }}
              />
            </Field>
            {result && (
              <div className="space-y-2">
                <p role="status" className="text-sm">
                  {problems.length === 0
                    ? `All ${plural(result.rows.length, 'line')} in ${fileName || 'the file'} are ready.`
                    : `${plural(problems.length, 'line')} need fixing before anything is added.`}
                </p>
                <List>
                  {(problems.length ? problems : result.rows).slice(0, 50).map((r) => (
                    <ListRow key={r.line} leading={<Badge variant={r.ok ? 'success' : 'danger'}>Line {r.line}</Badge>} title={r.message} />
                  ))}
                </List>
              </div>
            )}
            <FormError message={error} />
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>{result?.saved ? 'Done' : 'Cancel'}</Button>
          {!result?.saved && <Button variant="outline" disabled={busy || csv == null} onClick={() => void run(true)}>Check</Button>}
          {!result?.saved && <Button disabled={busy || csv == null || problems.length > 0} onClick={() => void run(false)}>Import</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
