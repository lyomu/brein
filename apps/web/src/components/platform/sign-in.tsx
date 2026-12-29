'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';

import { AuthCard, FormError } from '@/components/auth/auth-card';
import { CodeForm } from '@/components/auth/code-form';
import { MfaEnrol } from '@/components/auth/mfa-enrol';
import { errorMessage } from '@/lib/api';
import { platform, type SignInStep } from '@/lib/platform';

const readable = (e: unknown) => Promise.reject(new Error(errorMessage(e)));

/** Every step from a password (or an accepted invitation) to a signed-in session. */
export function StaffSignIn({ first = 'password', onDone }: { first?: 'password' | 'mfa' | 'enrol'; onDone: () => void }) {
  const [step, setStep] = useState<'password' | 'mfa' | 'enrol'>(first);
  const [codes, setCodes] = useState<string[] | null>(null);

  function next(r: SignInStep) {
    if (r.recoveryCodes?.length) setCodes(r.recoveryCodes);
    else if (r.next === 'done') onDone();
    else setStep(r.next);
  }

  if (codes) {
    return (
      <AuthCard title="Save your recovery codes" description="Each one signs you in once if you lose your authenticator app. They are shown only now.">
        <RecoveryCodeList codes={codes} />
        <Button className="mt-5 w-full" onClick={onDone}>
          I’ve saved them
        </Button>
      </AuthCard>
    );
  }
  if (step === 'mfa') {
    return (
      <AuthCard title="Two-step verification">
        <CodeForm allowRecovery onSubmit={async (code) => next(await platform.verify(code).catch(readable))} />
      </AuthCard>
    );
  }
  if (step === 'enrol') {
    return (
      <AuthCard title="Set up two-step verification" description="Everyone on the platform team uses an authenticator app.">
        <MfaEnrol start={() => platform.mfaSetup().catch(readable)} confirm={async (code) => next(await platform.mfaEnable(code).catch(readable))} />
      </AuthCard>
    );
  }
  return <PasswordStep onNext={next} />;
}

export function RecoveryCodeList({ codes }: { codes: string[] }) {
  return (
    <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-md border border-border bg-background p-4 font-mono text-sm text-foreground">
      {codes.map((c) => (
        <li key={c}>{c}</li>
      ))}
    </ul>
  );
}

function PasswordStep({ onNext }: { onNext: (r: SignInStep) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title="Platform admin" description="For the Company Brain team only." footer={<Link href="/forgot-password" className="underline">Forgot your password?</Link>}>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            onNext(await platform.login(email, password));
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Field id="email" label="Email">
          <Input id="email" type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="password" label="Password">
          <PasswordInput id="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Continue'}
        </Button>
      </form>
    </AuthCard>
  );
}
