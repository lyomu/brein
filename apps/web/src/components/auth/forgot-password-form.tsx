'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Field, Input } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';

import { AuthCard, FormError } from './auth-card';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (sent) {
    return (
      <AuthCard title="Check your email" footer={<Link href="/signin" className="underline">Back to sign in</Link>}>
        <p role="status" className="text-sm text-muted-foreground">
          If {email} has an account in this workspace, we’ve sent it a link to choose a new password. The link
          works once and expires in an hour.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="We’ll email you a link to choose a new one."
      footer={<Link href="/signin" className="underline">Back to sign in</Link>}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await unwrap(client.POST('/api/v1/auth/password/forgot', { body: { email } }));
            setSent(true);
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="email" label="Email">
          <Input id="email" type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>
    </AuthCard>
  );
}
