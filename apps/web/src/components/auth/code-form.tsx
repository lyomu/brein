'use client';

import { useState } from 'react';
import { Button, Field, Input } from '@company-brain/design-system';

import { FormError } from './auth-card';

/** Authenticator code entry; with allowRecovery, a recovery code works too. */
export function CodeForm({
  onSubmit,
  submitLabel = 'Verify',
  allowRecovery = false,
}: {
  onSubmit: (code: string) => Promise<void>;
  submitLabel?: string;
  allowRecovery?: boolean;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(code);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'That code didn’t work.');
          setCode('');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field
        id="code"
        label="Authenticator code"
        hint={
          allowRecovery
            ? 'The 6-digit code from your authenticator app. Lost it? Enter one of your recovery codes.'
            : 'The 6-digit code from your authenticator app.'
        }
      >
        <Input
          id="code"
          inputMode={allowRecovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoCapitalize="off"
          spellCheck={false}
          pattern={allowRecovery ? undefined : '[0-9 ]{6,7}'}
          maxLength={allowRecovery ? 13 : 7}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-describedby="code-hint"
        />
      </Field>
      <FormError message={error} />
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Checking…' : submitLabel}
      </Button>
    </form>
  );
}
