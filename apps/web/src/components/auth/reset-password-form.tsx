'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Input } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';

import { AuthCard, Field, FormError } from './auth-card';

export function ResetPasswordForm() {
  const params = useSearchParams();
  const [token] = useState(() => params.get('token') ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // Keep the token out of the address bar and browser history once it has been read.
  useEffect(() => {
    if (params.get('token')) window.history.replaceState(null, '', '/reset-password');
  }, [params]);

  if (!token) {
    return (
      <AuthCard title="This link is incomplete" footer={<Link href="/forgot-password" className="underline">Ask for a new link</Link>}>
        <p className="text-sm text-muted-foreground">Open the link from your email again, or ask for a new one.</p>
      </AuthCard>
    );
  }

  if (done) {
    return (
      <AuthCard title="Password changed">
        <p role="status" className="text-sm text-muted-foreground">
          You’ve been signed out everywhere. Sign in with your new password.
        </p>
        <Button className="mt-4 w-full" onClick={() => window.location.assign('/signin')}>
          Sign in
        </Button>
      </AuthCard>
    );
  }

  const mismatch = confirm.length > 0 && confirm !== password;

  return (
    <AuthCard title="Choose a new password" footer={<Link href="/signin" className="underline">Back to sign in</Link>}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (mismatch) return;
          setBusy(true);
          setError(null);
          try {
            await unwrap(client.POST('/api/v1/auth/password/reset', { body: { token, password } }));
            setDone(true);
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="password" label="New password" hint="At least 12 characters.">
          <Input
            id="password"
            type="password"
            required
            minLength={12}
            autoFocus
            autoComplete="new-password"
            aria-describedby="password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field id="confirm" label="Type it again" error={mismatch ? 'The passwords don’t match.' : null}>
          <Input
            id="confirm"
            type="password"
            required
            autoComplete="new-password"
            aria-invalid={mismatch}
            aria-describedby={mismatch ? 'confirm-error' : undefined}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy || mismatch}>
          {busy ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
    </AuthCard>
  );
}
