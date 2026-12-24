'use client';

import { usePeople } from '@/components/records/parts';
import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import { addAsset, placeAsset, saveLicence, updateAsset, type Asset, type Licence } from '@/lib/operations';
import { fromCents, toCents } from '@/lib/money';

type Close = { onClose: () => void; onSaved: () => void };

export function AssetForm({ asset, onClose, onSaved }: Close & { asset?: Asset }) {
  return (
    <RecordForm
      title={asset ? 'Edit asset' : 'New asset'}
      submitLabel={asset ? 'Save' : 'Add asset'}
      initial={asset ? { name: asset.name, tag: asset.tag, category: asset.category, purchasedOn: asset.purchasedOn ?? '', cost: fromCents(asset.costCents), warrantyUntil: asset.warrantyUntil ?? '', notes: asset.notes } : { category: 'device' }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120, placeholder: 'MacBook Pro 14' },
        { key: 'tag', label: 'Tag', required: true, maxLength: 40, half: true, placeholder: 'LT-014' },
        { key: 'category', label: 'Category', required: true, maxLength: 40, half: true },
        { key: 'purchasedOn', label: 'Bought on', type: 'date', half: true },
        { key: 'cost', label: 'Cost', type: 'money', half: true },
        ...(asset
          ? ([
              { key: 'warrantyUntil', label: 'Warranty until', type: 'date' },
              { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 },
            ] as FormFieldSpec[])
          : []),
      ]}
      onSubmit={async (v) => {
        const body = { name: v.name, tag: v.tag, category: v.category, purchasedOn: v.purchasedOn || null, costCents: toCents(v.cost) };
        await (asset ? updateAsset(asset.id, { ...body, warrantyUntil: v.warrantyUntil || null, notes: v.notes }) : addAsset(body));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function AssignAsset({ asset, onClose, onSaved }: Close & { asset: Asset }) {
  const people = usePeople();
  return (
    <RecordForm
      title={`Give ${asset.name} to someone`}
      description={asset.assignedName ? `${asset.assignedName} has it now.` : undefined}
      submitLabel="Assign"
      fields={[{ key: 'personId', label: 'Person', type: 'select', required: true, options: people.options.filter((p) => p.value !== asset.assignedTo) }]}
      onSubmit={async (v) => { await placeAsset(asset.id, { personId: v.personId }); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function LicenceForm({ licence, onClose, onSaved }: Close & { licence?: Licence }) {
  return (
    <RecordForm
      title={licence ? 'Edit licence' : 'New licence'}
      description="Managers are reminded before it renews."
      submitLabel={licence ? 'Save' : 'Add licence'}
      initial={licence && { name: licence.name, vendor: licence.vendor, seats: String(licence.seats), renewsOn: licence.renewsOn ?? '', cost: fromCents(licence.costCents), notes: licence.notes }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'vendor', label: 'Vendor', maxLength: 120 },
        { key: 'seats', label: 'Seats', type: 'number', required: true, min: Math.max(1, licence?.seatsUsed ?? 1), max: 100000, half: true },
        { key: 'cost', label: 'Cost', type: 'money', half: true },
        { key: 'renewsOn', label: 'Renews on', type: 'date' },
        ...(licence ? [{ key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 } as FormFieldSpec] : []),
      ]}
      onSubmit={async (v) => {
        const body = { name: v.name, vendor: v.vendor, seats: Number(v.seats), renewsOn: v.renewsOn || null, costCents: toCents(v.cost) };
        await saveLicence(licence?.id ?? null, licence ? { ...body, notes: v.notes } : body);
        onSaved();
      }}
      onClose={onClose}
    />
  );
}
