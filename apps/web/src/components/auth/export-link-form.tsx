'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';

import { ApiError, errorMessage } from '@/lib/api';
import { csrfToken } from '@/lib/assistant';

import { AuthCard, FormError } from './auth-card';

async function download(body: object) {
  const token = await csrfToken();
  const res = await fetch('/api/v1/export-links/open', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-xsrf-token': token } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = 'workspace-export.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens an export link the platform team sent: only an owner's own sign-in details unlock the download. */
export function ExportLinkForm() {
  const params = useSearchParams();
  const [token] = useState(() => params.get('token') ?? '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (params.get('token')) window.history.replaceState(null, '', '/workspace-export');
  }, [params]);

  if (!token) {
    return (
      <AuthCard title="This link is incomplete">
        <p className="text-sm text-muted-foreground">Open the link from your email again.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Download your workspace’s data" description="For owners of the workspace. Use the email and password you sign in with.">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await download({ token, email, password, code: code || null });
            setDone(true);
          } catch (err) {
            if (err instanceof ApiError && err.code === 'code_required') setNeedsCode(true);
            else setError(errorMessage(err));
          } finally {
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
        {needsCode && (
          <Field id="code" label="Authenticator code" hint="Or one of your recovery codes.">
            <Input id="code" required autoFocus autoComplete="one-time-code" aria-describedby="code-hint" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
        )}
        <FormError message={error} />
        {done && (
          <p role="status" className="text-sm text-muted-foreground">
            Your download has started.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Preparing…' : 'Download'}
        </Button>
      </form>
    </AuthCard>
  );
}
