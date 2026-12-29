'use client';

import { useState } from 'react';
import { Badge, Button, Card, CardDescription, CardHeader, Field, Heading, PasswordInput, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { CodeForm } from '@/components/auth/code-form';
import { MfaEnrol } from '@/components/auth/mfa-enrol';
import { client, errorMessage, unwrap } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';

import { RecoveryCodesPanel } from './recovery-codes';


export function SecuritySettings() {
  const me = useMe();
  const { refresh } = useSession();
  // Two-step settings cover the whole account, so changing them needs proof: the password to turn it on, a current
  // code to make new recovery codes (ADR 0052).
  const [started, setStarted] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const on = me.user.mfaEnabled;
  const remaining = me.user.recoveryCodesRemaining;

  async function regenerate(code: string) {
    let r;
    try {
      r = await unwrap(client.POST('/api/v1/auth/mfa/recovery-codes', { body: { code } }));
    } catch (e) {
      throw new Error(errorMessage(e));
    }
    setRegenerating(false);
    setCodes(r.recoveryCodes);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Heading size="section">Two-step verification</Heading>
          <Badge variant={on ? 'success' : 'neutral'} dot>
            {on ? 'On' : 'Off'}
          </Badge>
        </div>
        <CardDescription>
          Asks for a code from an authenticator app after your password. It applies to every workspace you belong to.
        </CardDescription>
        {!on && me.mfaNotice && (
          <p role="alert" className="mt-2 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
            {me.mfaNotice.blocked
              ? 'Your workspace requires two-step verification. Turn it on to keep using the workspace.'
              : 'Your workspace requires two-step verification. Turn it on before the deadline to keep using it.'}
          </p>
        )}
      </CardHeader>
      <div>
        {codes ? (
          <RecoveryCodesPanel
            codes={codes}
            onDone={() => {
              setCodes(null);
              void refresh();
            }}
          />
        ) : on ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">You’ll be asked for a code each time you sign in.</p>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Recovery codes</p>
                <p className={remaining <= 3 ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                  {remaining} of 10 left{remaining <= 3 ? '. Make new ones soon.' : '.'}
                </p>
              </div>
              {!regenerating && (
                <Button variant="secondary" onClick={() => setRegenerating(true)}>
                  Make new codes
                </Button>
              )}
            </div>
            {regenerating && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Enter a code from your authenticator app. Your old recovery codes stop working.
                </p>
                <CodeForm onSubmit={regenerate} submitLabel="Make new codes" />
              </div>
            )}
          </div>
        ) : started ? (
          <MfaEnrol
            start={() => Promise.resolve(started)}
            confirm={async (code) => {
              let result;
              try {
                result = await unwrap(client.POST('/api/v1/auth/mfa/enable', { body: { code } }));
              } catch (e) {
                throw new Error(errorMessage(e));
              }
              toast.success('Two-step verification is on.');
              setStarted(null);
              setCodes(result.recoveryCodes);
            }}
          />
        ) : asking ? (
          <ConfirmPassword
            onStarted={(setup) => {
              setAsking(false);
              setStarted(setup);
            }}
          />
        ) : (
          <Button onClick={() => setAsking(true)}>Set up authenticator app</Button>
        )}
      </div>
    </Card>
  );
}

/** Asks for the password, then starts two-step setup with it; a wrong password is shown here to try again. */
function ConfirmPassword({ onStarted }: { onStarted: (setup: { secret: string; otpauthUri: string }) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          onStarted(await unwrap(client.POST('/api/v1/auth/mfa/setup', { body: { password: value } })));
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field id="mfa-password" label="Your password">
        <PasswordInput
          id="mfa-password"
          required
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <FormError message={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Checking…' : 'Continue'}
      </Button>
    </form>
  );
}
