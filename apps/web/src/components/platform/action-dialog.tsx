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
  Field,
  FormStack,
  Input,
  PasswordInput,
  Textarea,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { ApiError, errorMessage } from '@/lib/api';
import { platform } from '@/lib/platform';

import { useStaff } from './console-shell';

export type StaffAction = {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Most changes need a reason, kept in the audit log. */
  reason?: boolean;
  /** Text that must be typed exactly, for the few things that can't be undone. */
  typed?: string;
  run: (reason: string) => Promise<unknown>;
};

/**
 * One dialog for every sensitive change: it says what will happen, takes the reason, and when the API wants a fresh
 * authenticator code, asks for it and carries on.
 */
export function ActionDialog({ action, onClose, children }: { action: StaffAction | null; onClose: () => void; children?: React.ReactNode }) {
  return (
    <Dialog open={action !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">{action && <ActionForm key={action.title} action={action} onClose={onClose}>{children}</ActionForm>}</DialogContent>
    </Dialog>
  );
}

function ActionForm({ action, onClose, children }: { action: StaffAction; onClose: () => void; children?: React.ReactNode }) {
  const { me } = useStaff();
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (needsCode) await platform.confirm(code);
      await action.run(reason.trim());
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'fresh_code_required') setNeedsCode(true);
      else setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{action.title}</DialogTitle>
        <DialogDescription>{action.description}</DialogDescription>
      </DialogHeader>
      <FormStack>
        {children}
        {action.typed && (
          <Field id="action-typed" label={`Type ${action.typed} to confirm`}>
            <Input id="action-typed" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        )}
        {action.reason !== false && (
          <Field id="action-reason" label="Reason" hint="Kept in the audit log. Customers don’t see it.">
            <Textarea id="action-reason" required minLength={5} maxLength={500} rows={2} aria-describedby="action-reason-hint" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        {needsCode &&
          (me.twoStep ? (
            <Field id="action-code" label="Authenticator code" hint="Sensitive changes need a new code every five minutes.">
              <Input id="action-code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-describedby="action-code-hint" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
          ) : (
            <Field id="action-code" label="Your password" hint="Sensitive changes ask again after five minutes.">
              <PasswordInput id="action-code" required autoFocus autoComplete="current-password" aria-describedby="action-code-hint" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
          ))}
      </FormStack>
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button type="submit" variant={action.danger ? 'danger' : 'primary'} disabled={busy || (!!action.typed && typed !== action.typed)}>
          {busy ? 'Working…' : action.confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
