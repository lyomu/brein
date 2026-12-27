'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormStack,
  Input,
  Textarea,
  type DropdownOption,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { PersonSelect, type PickablePerson } from '@/components/people/people-picker';
import { errorMessage } from '@/lib/api';

export interface FormFieldSpec {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'email' | 'date' | 'number' | 'money' | 'select' | 'person';
  required?: boolean;
  options?: readonly DropdownOption[];
  /** For `person`: who can be picked. */
  people?: readonly PickablePerson[];
  /** For `person`: offers an empty choice first, with this label. */
  noneLabel?: string;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  /** Shares its line with the next half-width field. */
  half?: boolean;
}

export type FormValues = Record<string, string>;

export interface RecordFormProps {
  title: string;
  description?: string;
  fields: readonly FormFieldSpec[];
  initial?: FormValues;
  submitLabel: string;
  /** Saves; a thrown error is shown in the form, which stays open with everything typed. */
  onSubmit: (values: FormValues) => Promise<unknown>;
  /** Something worked out from what is typed so far, shown under the fields (a total, a conversion). */
  summary?: (values: FormValues) => React.ReactNode;
  onClose: () => void;
}

/** Adds or edits one record in a dialog. Every business form is described by its fields, so they all look and behave alike. */
export function RecordForm({ title, description, fields, initial, submitLabel, onSubmit, onClose, summary }: RecordFormProps) {
  const [values, setValues] = useState<FormValues>(() => Object.fromEntries(fields.map((f) => [f.key, initial?.[f.key] ?? ''])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const missing = fields.some((f) => f.required && !values[f.key]?.trim());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // A form inside a portal still bubbles through React to the page's own form.
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={description ? undefined : 'sr-only'}>{description ?? 'Fill in the details, then save.'}</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <div className="grid grid-cols-2 gap-x-4 gap-y-5">
              {fields.map((f, i) => {
                const id = `rf-${f.key}`;
                const set = (v: string) => setValues((s) => ({ ...s, [f.key]: v }));
                return (
                  <Field key={f.key} id={id} label={f.required ? f.label : <>{f.label} <span className="font-normal text-muted-foreground">(optional)</span></>} hint={f.hint} className={f.half ? 'col-span-2 sm:col-span-1' : 'col-span-2'}>
                    {f.type === 'person' ? (
                      <PersonSelect id={id} value={values[f.key] ?? ''} onChange={set} people={f.people ?? []} noneLabel={f.noneLabel} />
                    ) : f.type === 'select' ? (
                      <Dropdown id={id} value={values[f.key] ?? ''} onChange={set} options={f.required && !values[f.key] ? [{ value: '', label: 'Choose…', disabled: true }, ...(f.options ?? [])] : (f.options ?? [])} />
                    ) : f.type === 'textarea' ? (
                      <Textarea id={id} rows={4} autoFocus={i === 0} maxLength={f.maxLength} placeholder={f.placeholder} value={values[f.key]} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <Input
                        id={id}
                        type={f.type === 'money' ? 'number' : (f.type ?? 'text')}
                        step={f.type === 'money' ? '0.01' : undefined}
                        min={f.type === 'money' ? 0 : f.min}
                        max={f.max}
                        maxLength={f.maxLength}
                        autoFocus={i === 0}
                        placeholder={f.placeholder}
                        value={values[f.key]}
                        onChange={(e) => set(e.target.value)}
                      />
                    )}
                  </Field>
                );
              })}
            </div>
            {summary?.(values)}
            <FormError message={error} />
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || missing}>{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
