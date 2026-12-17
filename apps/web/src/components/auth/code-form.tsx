'use client';

import { useState } from 'react';
import { Button, Input } from '@company-brain/design-system';

import { Field, FormError } from './auth-card';

/** Six-digit authenticator code entry. */
export function CodeForm({ onSubmit, submitLabel = 'Verify' }: { onSubmit: (code: string) => Promise<void>; submitLabel?: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-4"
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
      <Field id="code" label="Authenticator code" hint="The 6-digit code from your authenticator app.">
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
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
