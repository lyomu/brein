'use client';

import Link from '@/lib/nav';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { companyOf } from '@/lib/company';
import { safeNext } from '@/lib/host';

import { AuthCard, FormError } from './auth-card';
import { CodeForm } from './code-form';

type Company = { slug: string; name: string };

/**
 * Sign-in on the shared address (ADR 0052): signing in names no company. Afterwards the person goes back to the company
 * page they came from, or to their only company, or picks one. Each company then opens under its own rules.
 */
export function SigninForm() {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const handoff = params.get('handoff');
  const [step, setStep] = useState<'checking' | 'password' | 'code' | 'handoff' | 'choose' | 'sso'>(handoff ? 'handoff' : 'checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const usedHandoff = useRef(false);
  const ssoProblem = params.get('sso');

  /** Where to go once signed in: the company page asked for, the only company, or a choice. */
  const finish = useCallback(async () => {
    if (companyOf(next)) {
      window.location.assign(next);
      return;
    }
    const account = await unwrap(client.GET('/api/v1/auth/account')).catch(() => null);
    if (!account) {
      setStep('password');
      return;
    }
    const list = account.workspaces.map((w) => ({ slug: w.slug, name: w.name }));
    if (list.length === 1) window.location.assign(`/w/${list[0]!.slug}${next === '/' ? '' : next}`);
    else {
      setCompanies(list);
      setStep('choose');
    }
  }, [next]);

  // Already signed in on this browser: skip straight to the company.
  useEffect(() => {
    if (handoff) return;
    void unwrap(client.GET('/api/v1/auth/account'))
      .then(() => finish())
      .catch(() => setStep('password'));
  }, [handoff, finish]);

  // Arriving from sign-up: trade the one-time token for a session.
  useEffect(() => {
    if (!handoff || usedHandoff.current) return;
    usedHandoff.current = true;
    window.history.replaceState(null, '', '/signin');
    unwrap(client.POST('/api/v1/auth/handoff', { body: { token: handoff } }))
      .then((r) => (r.mfaRequired ? setStep('code') : finish()))
      .catch((e) => {
        setError(errorMessage(e));
        setStep('password');
      });
  }, [handoff, finish]);

  if (step === 'handoff' || step === 'checking') {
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
            } catch (e) {
              throw new Error(errorMessage(e));
            }
            await finish();
          }}
        />
      </AuthCard>
    );
  }

  if (step === 'choose') {
    return (
      <AuthCard title="Choose a workspace" description={companies.length ? undefined : 'Your account isn’t in any workspace yet.'}>
        {companies.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ask a workspace admin to invite you, or start your own workspace.</p>
        ) : (
          <ul className="space-y-2">
            {companies.map((c) => (
              <li key={c.slug}>
                <a
                  href={`/w/${c.slug}`}
                  className="flex h-10 items-center justify-between rounded border border-border px-3 text-sm font-medium text-foreground hover:bg-muted"
                >
                  <span>{c.name}</span>
                  <span className="text-muted-foreground">/w/{c.slug}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </AuthCard>
    );
  }

  if (step === 'sso') {
    return (
      <AuthCard title="Single sign-on" description="Enter your work email to continue with your company’s sign-in.">
        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await unwrap(client.GET('/api/v1/auth/sso/discover', { params: { query: { email } } }));
              if (r.workspaceUrl) {
                window.location.assign(r.workspaceUrl);
                return;
              }
              setError('Single sign-on isn’t set up for that email address. Sign in with your password instead.');
            } catch (err) {
              setError(errorMessage(err));
            }
            setBusy(false);
          }}
        >
          <Field id="sso-email" label="Work email">
            <Input id="sso-email" type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <FormError message={error} />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Finding your company…' : 'Continue'}
          </Button>
          <Button type="button" variant="ghost" className="w-full" onClick={() => setStep('password')}>
            Use a password instead
          </Button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Sign in">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await unwrap(client.POST('/api/v1/auth/login', { body: { email, password } }));
            if (r.mfaRequired) {
              setStep('code');
              setBusy(false);
            } else await finish();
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
          <PasswordInput
            id="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <FormError
          message={
            error ??
            (ssoProblem === 'not-a-member'
              ? 'Your account is not a member of this workspace. Ask an admin to add you.'
              : ssoProblem
                ? 'Single sign-on did not work. Try again.'
                : null)
          }
        />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <Button type="button" variant="outline" className="w-full" onClick={() => setStep('sso')}>
          Sign in with single sign-on
        </Button>
      </form>
    </AuthCard>
  );
}
