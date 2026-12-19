'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Input } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { safeNext } from '@/lib/host';

import { AuthCard, Field, FormError } from './auth-card';
import { CodeForm } from './code-form';

export function SigninForm() {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const handoff = params.get('handoff');
  const [step, setStep] = useState<'password' | 'code' | 'handoff'>(handoff ? 'handoff' : 'password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usedHandoff = useRef(false);
  const [host, setHost] = useState<string>();

  const finish = () => window.location.assign(next);

  useEffect(() => setHost(window.location.host), []);
  const [sso, setSso] = useState(false);
  useEffect(() => {
    void fetch('/api/v1/auth/sso/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { enabled?: boolean } | null) => setSso(s?.enabled === true))
      .catch(() => undefined);
  }, []);
  const ssoProblem = params.get('sso');

  // Arriving from sign-up or a workspace switch: trade the one-time token for a session.
  useEffect(() => {
    if (!handoff || usedHandoff.current) return;
    usedHandoff.current = true;
    window.history.replaceState(null, '', '/signin');
    unwrap(client.POST('/api/v1/auth/handoff', { body: { token: handoff } }))
      .then((r) => (r.mfaRequired ? setStep('code') : window.location.assign(next)))
      .catch((e) => {
        setError(errorMessage(e));
        setStep('password');
      });
  }, [handoff, next]);

  if (step === 'handoff') {
    return (
      <AuthCard title="Signing you in…">
        <p role="status" className="text-sm text-muted-foreground">
          One moment.
        </p>
      </AuthCard>
    );
  }

  if (step === 'code') {
    return (
      <AuthCard title="Two-step verification" description="Enter the code from your authenticator app.">
        <CodeForm
          allowRecovery
          onSubmit={async (code) => {
            try {
              await unwrap(client.POST('/api/v1/auth/mfa/verify', { body: { code } }));
              finish();
            } catch (e) {
              throw new Error(errorMessage(e));
            }
          }}
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Sign in" description={host ? `to ${host}` : undefined}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await unwrap(client.POST('/api/v1/auth/login', { body: { email, password } }));
            if (r.mfaRequired) {
              setStep('code');
              setBusy(false);
            } else finish();
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Field id="email" label="Email">
          <Input id="email" type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field
          id="password"
          label="Password"
          hint={
            <Link href="/forgot-password" className="underline">
              Forgot your password?
            </Link>
          }
        >
          <Input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <FormError message={error ?? (ssoProblem === 'not-a-member' ? 'Your account is not a member of this workspace. Ask an admin to add you.' : ssoProblem ? 'Single sign-on did not work. Try again.' : null)} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        {sso && (
          <a href="/api/v1/auth/sso/start" className="inline-flex h-9 w-full items-center justify-center rounded border border-border text-sm font-medium text-foreground">
            Sign in with single sign-on
          </a>
        )}
      </form>
    </AuthCard>
  );
}
