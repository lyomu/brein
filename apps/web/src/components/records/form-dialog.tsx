'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormStack } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';

export interface FormDialogProps {
  title: string;
  description?: string;
  submitLabel: string;
  /** False while something required is missing. */
  ready: boolean;
  /** Saves; a thrown error is shown in the dialog, which stays open with everything typed. */
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * A larger form in a dialog, for records with lines (orders, invoices, expense claims), where the fields don't
 * fit RecordForm's single list. It behaves as RecordForm does: saving closes it, an error keeps it open.
 */
export function FormDialog({ title, description, submitLabel, ready, onSubmit, onClose, children }: FormDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // A form inside a portal still bubbles through React to the page's own form.
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={description ? undefined : 'sr-only'}>{description ?? 'Fill in the details, then save.'}</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            {children}
            <FormError message={error} />
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !ready}>{busy ? 'Saving…' : submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A titled group of fields inside a FormDialog. */
export function FormPart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 text-sm font-semibold text-foreground">{title}</legend>
      {children}
    </fieldset>
  );
}
