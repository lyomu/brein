'use client';

import { useState } from 'react';
import {
  Button,
  DataList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormRow,
  Input,
  toast,
} from '@company-brain/design-system';

import { plural, StatusBadge } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { importCrm, type CrmImportKind, type ImportResult } from '@/lib/business';

const MAX_BYTES = 1_000_000;

const KINDS: { value: CrmImportKind; label: string; header: string; sample: string }[] = [
  { value: 'leads', label: 'Leads', header: 'Name,Company,Email,Source', sample: 'Sam Lee,Northwind Traders,sam@northwind.example,Referral' },
  { value: 'customers', label: 'Customers', header: 'Name,Website,Notes', sample: 'Northwind Traders,northwind.example,' },
  { value: 'contacts', label: 'Contacts', header: 'Customer,Name,Email,Phone,Job title,Main', sample: 'Northwind Traders,Sam Lee,sam@northwind.example,+1 555 0100,Buyer,yes' },
];

const ACTIONS = { create: { status: 'new', label: 'Will be added' }, skip: { status: 'pending', label: 'Skipped' }, error: { status: 'rejected', label: 'Has a problem' } } as const;

/** Imports leads, customers or contacts from a CSV file: preview what each row will do, then save. */
export function CrmImport({ initial = 'leads', onClose, onDone }: { initial?: CrmImportKind; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<CrmImportKind>(initial);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spec = KINDS.find((k) => k.value === kind)!;
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${spec.header}\r\n${spec.sample}\r\n`)}`;

  async function check(csv: string, which: CrmImportKind) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await importCrm(which, csv, false));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError('Import files are up to 1 MB. Split it into smaller files.');
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const t = String(reader.result ?? '');
      setText(t);
      void check(t, kind);
    };
    reader.onerror = () => setError('That file could not be read.');
    reader.readAsText(file);
  }

  async function save() {
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const done = await importCrm(kind, text, true);
      toast(`${plural(done.created, kind.slice(0, -1), kind)} added${done.skipped ? `, ${done.skipped} skipped` : ''}${done.errors ? `, ${done.errors} left out` : ''}.`);
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import from CSV</DialogTitle>
          <DialogDescription>
            The first row names the columns. Nothing is saved until you check the preview and choose Import. <a href={template} download={`${kind}-template.csv`} className="text-primary hover:underline">Download a template</a>.
          </DialogDescription>
        </DialogHeader>
        <FormRow className="py-2">
          <Field id="imp-kind" label="What to import">
            <Dropdown id="imp-kind" className="w-40" value={kind} options={KINDS} onChange={(v) => { setKind(v as CrmImportKind); if (text) void check(text, v as CrmImportKind); }} />
          </Field>
          <Field id="imp-file" label="File" hint={`Columns: ${spec.header.replaceAll(',', ', ')}. Up to 2,000 rows.`} className="min-w-64 flex-1">
            <Input id="imp-file" type="file" accept=".csv,text/csv" onChange={(e) => choose(e.target.files?.[0])} />
          </Field>
        </FormRow>
        {busy && !result && <p className="text-sm text-muted-foreground">Reading {fileName}…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {result && (
          <div className="space-y-3">
            <p className="text-sm" aria-live="polite">
              {plural(result.created, 'row', 'rows')} will be added, {result.skipped} skipped because they already exist, {plural(result.errors, 'row has', 'rows have')} a problem.
            </p>
            <DataList
              label="Import preview"
              rows={result.rows}
              rowKey={(r) => String(r.line)}
              filters={[{ key: 'action', label: 'Result', options: Object.entries(ACTIONS).map(([value, a]) => ({ value, label: a.label })), matches: (r, v) => r.action === v }]}
              columns={[
                { key: 'line', header: 'Line', sort: (r) => r.line, cell: (r) => r.line },
                { key: 'name', header: 'Name', cell: (r) => r.label || '–' },
                { key: 'action', header: 'Result', cell: (r) => <StatusBadge status={ACTIONS[r.action].status} label={ACTIONS[r.action].label} /> },
                { key: 'message', header: 'Why', cell: (r) => r.message || '' },
              ]}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !result || result.created === 0} onClick={() => void save()}>{result ? `Import ${plural(result.created, 'row', 'rows')}` : 'Import'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
