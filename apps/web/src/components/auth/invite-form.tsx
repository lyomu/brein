'use client';

import { useEffect, useState } from 'react';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';

import { client, errorMessage, unwrap, type InvitationPreview as Preview } from '@/lib/api';

import { AuthCard, FormError } from './auth-card';
import { CodeForm } from './code-form';
import { currentCompany, pagePath } from '@/lib/company';
import { socialMessage, startUrl, type Provider } from '@/lib/social';

import { SocialButtons } from './social-buttons';

export function InviteForm({ token }: { token: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);

  // Back from Google or Microsoft without joining (ADR 0053): say why.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('social')) setError(socialMessage(q.get('social'), q.get('provider')));
  }, []);

  useEffect(() => {
    unwrap(client.GET('/api/v1/invitations/{token}/preview', { params: { path: { token } } }))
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
          allowRecovery
          onSubmit={async (code) => {
            try {
              await unwrap(client.POST('/api/v1/auth/mfa/verify', { body: { code } }));
              window.location.assign(pagePath('/'));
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
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await unwrap(
              client.POST('/api/v1/invitations/{token}/accept', {
                params: { path: { token } },
                body: preview.existingAccount ? { password } : { name, password },
              }),
            );
            if (r.mfaRequired) setNeedsCode(true);
            else window.location.assign(pagePath('/'));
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
          <PasswordInput
            id="password"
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
        {/* Only the buttons this company allows; the provider's address must be the invited one. */}
        <SocialButtons
          disabled={busy}
          allowed={(preview as Preview & { logins?: Provider[] }).logins ?? []}
          hrefFor={(p) => startUrl(p, 'invite', { company: currentCompany(), invite: token })}
        />
      </form>
    </AuthCard>
  );
}
