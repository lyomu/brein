'use client';

import { useEffect, useState } from 'react';
import { Button, Card, Dropdown, Field, FormRow, Input, Section, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { documentFormats, renderNumber, saveDocumentFormat, type DocumentFormat } from '@/lib/business';
import { useData } from '@/lib/use-data';

const RESETS: { value: DocumentFormat['reset']; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'yearly', label: 'Every year' },
  { value: 'monthly', label: 'Every month' },
];

function Row({ f, canEdit, onSaved }: { f: DocumentFormat; canEdit: boolean; onSaved: () => Promise<void> }) {
  const [format, setFormat] = useState(f.format);
  const [reset, setReset] = useState(f.reset);
  const [next, setNext] = useState(String(f.nextValue));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setFormat(f.format);
    setReset(f.reset);
    setNext(String(f.nextValue));
  }, [f]);
  const nextValue = Number(next);
  const dirty = format !== f.format || reset !== f.reset || nextValue !== f.nextValue;
  const preview = /\{SEQ(:\d)?\}/.test(format) && nextValue > 0 ? renderNumber(format, nextValue) : '…';

  const save = async () => {
    setSaving(true);
    try {
      await saveDocumentFormat(f.docType, { format: format.trim(), reset, nextValue: nextValue !== f.nextValue ? nextValue : null });
      setError(null);
      toast(`${f.name} numbering saved. It applies to new ones.`);
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-foreground">{f.name}</span>
        <span className="text-xs text-muted-foreground">Next: <span className="font-mono text-foreground">{preview}</span></span>
      </div>
      <FormRow>
        <Field id={`num-${f.docType}`} label="Format" className="min-w-48 flex-1">
          <Input id={`num-${f.docType}`} className="font-mono" value={format} maxLength={40} disabled={!canEdit} onChange={(e) => setFormat(e.target.value)} />
        </Field>
        <Field id={`num-${f.docType}-reset`} label="Start again" className="w-40">
          <Dropdown id={`num-${f.docType}-reset`} aria-label="Start again" value={reset} disabled={!canEdit} options={RESETS}
            onChange={(v) => setReset(v as DocumentFormat['reset'])} />
        </Field>
        <Field id={`num-${f.docType}-next`} label="Next number" className="w-32">
          <Input id={`num-${f.docType}-next`} type="number" min={f.nextValue} value={next} disabled={!canEdit} onChange={(e) => setNext(e.target.value)} />
        </Field>
        {canEdit && <Button variant="secondary" disabled={!dirty} loading={saving} onClick={() => void save()}>Save</Button>}
      </FormRow>
      <FormError message={error} />
    </li>
  );
}

/**
 * Workspace settings → Document numbers (ADR 0047): purchase orders, bills, quotes and invoices are numbered by the
 * workspace, in the format set here. Numbers are never reused; a new format applies to new documents only.
 */
export function NumberingSection({ canEdit }: { canEdit: boolean }) {
  const formats = useData('document-formats', () => documentFormats(), []);
  if (!formats.data?.length) return null;
  return (
    <Section
      id="numbering"
      title="Document numbers"
      description="Use {YYYY}, {YY} and {MM} for the date and {SEQ} for the counter ({SEQ:4} pads it to four digits). Numbers are never reused, and a change applies to new documents only. The next number can only move forward, for carrying on from another system."
    >
      <Card className="p-0">
        <ul className="divide-y divide-border">
          {formats.data.map((f) => <Row key={f.docType} f={f} canEdit={canEdit} onSaved={formats.reload} />)}
        </ul>
      </Card>
    </Section>
  );
}
