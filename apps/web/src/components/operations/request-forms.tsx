'use client';

import { useState } from 'react';
import {
  Button,
  Checkbox,
  CheckField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormStack,
  Icon,
  Input,
  Section,
  Textarea,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { rows, words } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { client, errorMessage, unwrap } from '@/lib/api';
import { saveForm, submitForm, type Form, type FormField } from '@/lib/operations';
import { sampleTeams } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'].map((p) => ({ value: p, label: words(p) }));
export const CATEGORIES: Record<string, string> = { hr: 'HR', it: 'IT', leave: 'Leave', procurement: 'Procurement', other: 'Other' };
const TYPES = [{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' }, { value: 'select', label: 'Choice from a list' }];

/** Hours as people say them: "4 hours", "3 days". */
export const hours = (h: number) => (h >= 48 && h % 24 === 0 ? `${h / 24} days` : h === 1 ? '1 hour' : `${h} hours`);

/** Fills in a published form and sends it. Answers are prefixed so none can clash with the priority. */
export function FillForm({ form, onClose, onSent }: { form: Form; onClose: () => void; onSent: () => void }) {
  return (
    <RecordForm
      title={form.name}
      description={[form.description, form.slaHours && `Usually answered within ${hours(form.slaHours)}.`].filter(Boolean).join(' ') || undefined}
      submitLabel="Send request"
      initial={{ priority: 'normal' }}
      fields={[
        ...form.fields.map((f) => ({
          key: `a_${f.key}`,
          label: f.label,
          required: f.required,
          maxLength: 2000,
          type: f.type as 'text' | 'number' | 'date' | 'select',
          options: f.type === 'select' ? [...(f.required ? [] : [{ value: '', label: 'No answer' }]), ...f.options.map((o) => ({ value: o, label: o }))] : undefined,
        })),
        { key: 'priority', label: 'Priority', type: 'select' as const, required: true, options: PRIORITIES },
      ]}
      onSubmit={async ({ priority, ...answers }) => {
        await submitForm(form.id, Object.fromEntries(Object.entries(answers).map(([k, v]) => [k.slice(2), v])), priority);
        onSent();
      }}
      onClose={onClose}
    />
  );
}

/** A question while it is being written: its choices are kept as typed, one per line. */
interface Draft extends Omit<FormField, 'options'> { id: number; choices: string }

/** A stored name for a new question, from its label. Existing questions keep theirs, so old answers still match. */
export function fieldKey(label: string, taken: readonly string[]) {
  const base = (label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '') || 'question').slice(0, 26).replace(/_+$/, '');
  for (let n = 1; ; n++) {
    const key = n === 1 ? base : `${base}_${n}`;
    if (!taken.includes(key)) return key;
  }
}

/** Builds or changes a request form: its questions, who answers it, and how fast. */
export function FormBuilder({ form, onClose, onSaved }: { form?: Form; onClose: () => void; onSaved: () => void }) {
  const teams = useData('teams', () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  const [name, setName] = useState(form?.name ?? '');
  const [description, setDescription] = useState(form?.description ?? '');
  const [category, setCategory] = useState(form?.category ?? 'it');
  const [sla, setSla] = useState(form?.slaHours ? String(form.slaHours) : '');
  const [team, setTeam] = useState(form?.handlerTeamId ?? '');
  const [published, setPublished] = useState(form?.published ?? true);
  const [next, setNext] = useState(form?.fields.length ?? 1);
  const [fields, setFields] = useState<Draft[]>(() => form?.fields.map((f, id) => ({ ...f, id, choices: f.options.join('\n') })) ?? [{ id: 0, key: '', label: '', type: 'text', required: true, choices: '' }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (id: number, p: Partial<Draft>) => setFields((l) => l.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const move = (i: number, by: number) => setFields((l) => { const c = [...l]; [c[i], c[i + by]] = [c[i + by]!, c[i]!]; return c; });
  const choices = (f: Draft) => [...new Set(f.choices.split('\n').map((o) => o.trim()).filter(Boolean))];
  const incomplete = !name.trim() || fields.some((f) => !f.label.trim() || (f.type === 'select' && choices(f).length === 0));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const keys = fields.map((f) => f.key).filter(Boolean);
    const ready = fields.map((f) => {
      const key = f.key || fieldKey(f.label, keys);
      if (!f.key) keys.push(key);
      return { key, label: f.label.trim(), type: f.type, required: f.required, options: f.type === 'select' ? choices(f) : [] };
    });
    try {
      await saveForm(form?.id ?? null, { name, category, description, fields: ready, slaHours: sla ? Number(sla) : null, handlerTeamId: team || null, published });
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{form ? 'Edit form' : 'New form'}</DialogTitle>
            <DialogDescription>People fill this in, and it lands in the queue of whoever answers it.</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="fb-name" label="Name"><Input id="fb-name" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field id="fb-desc" label="Description"><Textarea id="fb-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="fb-cat" label="Category"><Dropdown id="fb-cat" value={category} onChange={(v) => setCategory(v as Form['category'])} options={Object.entries(CATEGORIES).map(([value, label]) => ({ value, label }))} /></Field>
              <Field id="fb-team" label="Answered by"><Dropdown id="fb-team" value={team} onChange={setTeam} options={[{ value: '', label: 'Managers' }, ...rows(teams.data).map((t) => ({ value: t.id, label: t.name }))]} /></Field>
              <Field id="fb-sla" label="Answer within (hours)"><Input id="fb-sla" type="number" min={1} max={8760} value={sla} onChange={(e) => setSla(e.target.value)} /></Field>
            </div>
            <Section title="Questions" size="card" actions={<Button type="button" size="sm" variant="outline" onClick={() => { setFields((l) => [...l, { id: next, key: '', label: '', type: 'text', required: false, choices: '' }]); setNext(next + 1); }}><Icon name="add" size={16} /> Add question</Button>}>
              {fields.length === 0 && <p className="text-sm text-muted-foreground">No questions: people only choose a priority.</p>}
              <ol className="space-y-3">
                {fields.map((f, i) => (
                  <li key={f.id} className="space-y-4 rounded-lg border border-border p-4">
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                      <Field id={`fb-l-${f.id}`} label={`Question ${i + 1}`}><Input id={`fb-l-${f.id}`} maxLength={120} value={f.label} onChange={(e) => patch(f.id, { label: e.target.value })} /></Field>
                      <Field id={`fb-t-${f.id}`} label="Answer"><Dropdown id={`fb-t-${f.id}`} value={f.type} onChange={(v) => patch(f.id, { type: v as FormField['type'] })} options={TYPES} /></Field>
                    </div>
                    {f.type === 'select' && <Field id={`fb-o-${f.id}`} label="Choices" hint="One on each line."><Textarea id={`fb-o-${f.id}`} rows={3} value={f.choices} onChange={(e) => patch(f.id, { choices: e.target.value })} /></Field>}
                    <div className="flex items-center gap-1">
                      <CheckField id={`fb-r-${f.id}`} label="Must be answered" className="mr-auto"><Checkbox id={`fb-r-${f.id}`} checked={f.required} onCheckedChange={(c) => patch(f.id, { required: c === true })} /></CheckField>
                      <Button type="button" size="icon-sm" variant="ghost" disabled={i === 0} aria-label={`Move question ${i + 1} up`} onClick={() => move(i, -1)}><Icon name="arrow_upward" size={16} /></Button>
                      <Button type="button" size="icon-sm" variant="ghost" disabled={i === fields.length - 1} aria-label={`Move question ${i + 1} down`} onClick={() => move(i, 1)}><Icon name="arrow_downward" size={16} /></Button>
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove question ${i + 1}`} onClick={() => setFields((l) => l.filter((x) => x.id !== f.id))}><Icon name="delete" size={16} /></Button>
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
            <CheckField id="fb-pub" label="Published" hint="Only published forms can be filled in."><Checkbox id="fb-pub" checked={published} onCheckedChange={(c) => setPublished(c === true)} /></CheckField>
            <FormError message={error} />
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || incomplete}>{form ? 'Save' : 'Add form'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
