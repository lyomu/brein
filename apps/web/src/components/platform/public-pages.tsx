'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';

import { AuthCard, FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { platform } from '@/lib/platform';

import { StaffSignIn } from './sign-in';

const signIn = (
  <Link href="/" className="underline">
    Back to sign in
  </Link>
);

/** The token from the link, taken out of the address bar and history once read. */
function useToken(): string {
  const params = useSearchParams();
  const [token] = useState(() => params.get('token') ?? '');
  useEffect(() => {
    if (params.get('token')) window.history.replaceState(null, '', window.location.pathname);
  }, [params]);
  return token;
}

function useSubmit(action: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, onSubmit };
}

export function StaffJoin() {
  const token = useToken();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [next, setNext] = useState<'mfa' | 'enrol' | null>(null);
  const home = () => window.location.assign('/');
  const { error, busy, onSubmit } = useSubmit(async () => {
    const r = await platform.join(token, name, password);
    if (r.next === 'done') home();
    else setNext(r.next);
  });

  if (next) return <StaffSignIn first={next} onDone={home} />;
  if (!token) {
    return (
      <AuthCard title="This link is incomplete" footer={signIn}>
        <p className="text-sm text-muted-foreground">Open the link from your invitation email again, or ask an Owner for a new one.</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Join the platform team" description="Choose a password. Next, you’ll set up an authenticator app.">
      <form className="space-y-5" onSubmit={onSubmit}>
        <Field id="name" label="Your name">
          <Input id="name" required autoFocus maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="password" label="Password" hint="At least 12 characters.">
          <PasswordInput id="password" required minLength={12} autoComplete="new-password" aria-describedby="password-hint" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Joining…' : 'Continue'}
        </Button>
      </form>
    </AuthCard>
  );
}

export function StaffForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async () => {
    await platform.forgot(email);
    setSent(true);
  });
  if (sent) {
    return (
      <AuthCard title="Check your email" footer={signIn}>
        <p role="status" className="text-sm text-muted-foreground">
          If {email} has a staff account, we’ve sent it a link to choose a new password. The link works once and expires in an hour.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Reset your password" description="We’ll email you a link. You’ll still need your authenticator app." footer={signIn}>
      <form className="space-y-5" onSubmit={onSubmit}>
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

export function StaffResetPassword() {
  const token = useToken();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async () => {
    await platform.reset(token, password);
    setDone(true);
  });
  if (done) {
    return (
      <AuthCard title="Password changed" footer={signIn}>
        <p role="status" className="text-sm text-muted-foreground">
          You’ve been signed out everywhere. Sign in with your new password.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password" footer={signIn}>
      <form className="space-y-5" onSubmit={onSubmit}>
        <Field id="password" label="New password" hint="At least 12 characters.">
          <PasswordInput id="password" required minLength={12} autoFocus autoComplete="new-password" aria-describedby="password-hint" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
    </AuthCard>
  );
}
