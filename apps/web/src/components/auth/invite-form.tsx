'use client';

import { useEffect, useState } from 'react';
import { Button, Input } from '@company-brain/design-system';

import { api, errorMessage } from '@/lib/api';

import { AuthCard, Field, FormError } from './auth-card';
import { CodeForm } from './code-form';

interface Preview {
  tenantName: string;
  email: string;
  kind: 'member' | 'guest';
  invitedBy: string;
  existingAccount: boolean;
}

export function InviteForm({ token }: { token: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);

  useEffect(() => {
    api<Preview>(`/invitations/${encodeURIComponent(token)}/preview`)
      .then(setPreview)
      .catch((e) => setLoadError(errorMessage(e)));
  }, [token]);

  if (loadError) {
    return (
      <AuthCard title="This invitation can’t be used" description={loadError}>
        <p className="text-sm text-muted-foreground">Ask the person who invited you to send a new one.</p>
      </AuthCard>
    );
  }
  if (!preview) {
    return (
      <AuthCard title="Checking your invitation…">
        <p role="status" className="text-sm text-muted-foreground">
          One moment.
        </p>
      </AuthCard>
    );
  }
  if (needsCode) {
    return (
      <AuthCard title="Two-step verification" description="Your account uses an authenticator app.">
        <CodeForm
          onSubmit={async (code) => {
            try {
              await api('/auth/mfa/verify', { body: { code } });
              window.location.assign('/');
            } catch (e) {
              throw new Error(errorMessage(e));
            }
          }}
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={`Join ${preview.tenantName}`}
      description={
        <>
          {preview.invitedBy} invited <strong className="font-semibold text-foreground">{preview.email}</strong>
          {preview.kind === 'guest' ? ' as a guest.' : '.'}
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ mfaRequired: boolean }>(`/invitations/${encodeURIComponent(token)}/accept`, {
              body: preview.existingAccount ? { password } : { name, password },
            });
            if (r.mfaRequired) setNeedsCode(true);
            else window.location.assign('/');
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        {!preview.existingAccount && (
          <Field id="name" label="Your name">
            <Input id="name" required autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <Field
          id="password"
          label={preview.existingAccount ? 'Your Company Brain password' : 'Choose a password'}
          hint={preview.existingAccount ? 'You already have an account with this email.' : 'At least 12 characters.'}
        >
          <Input
            id="password"
            type="password"
            required
            minLength={preview.existingAccount ? 1 : 12}
            autoComplete={preview.existingAccount ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby="password-hint"
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Joining…' : 'Accept and join'}
        </Button>
      </form>
    </AuthCard>
  );
}
