'use client';

import { useState } from 'react';
import { Button, Card, CardDescription, CardHeader, Input, toast } from '@company-brain/design-system';

import { Field, FormError } from '@/components/auth/auth-card';
import { client, errorMessage, unwrap } from '@/lib/api';

export function ChangePasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Card>
      <CardHeader>
        <h2 className="font-display text-sm font-semibold text-foreground">Password</h2>
        <CardDescription>Changing it signs you out on every other device. You stay signed in here.</CardDescription>
      </CardHeader>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await unwrap(
              client.POST('/api/v1/auth/password/change', { body: { currentPassword: current, newPassword: next } }),
            );
            setCurrent('');
            setNext('');
            toast.success('Password changed. Other devices have been signed out.');
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="current-password" label="Current password">
          <Input
            id="current-password"
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </Field>
        <Field id="new-password" label="New password" hint="At least 12 characters.">
          <Input
            id="new-password"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            aria-describedby="new-password-hint"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}
