'use client';

import { useState } from 'react';
import { Badge, Button, Card, CardDescription, CardHeader, toast } from '@company-brain/design-system';

import { MfaEnrol } from '@/components/auth/mfa-enrol';
import { client, errorMessage, unwrap } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';

import { RecoveryCodesPanel } from './recovery-codes';

const H = 'font-display text-sm font-semibold text-foreground';

export function SecuritySettings() {
  const me = useMe();
  const { refresh } = useSession();
  const [enrolling, setEnrolling] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const on = me.user.mfaEnabled;
  const remaining = me.user.recoveryCodesRemaining;

  async function regenerate() {
    try {
      const r = await unwrap(client.POST('/api/v1/auth/mfa/recovery-codes'));
      setCodes(r.recoveryCodes);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <h2 className={H}>Two-step verification</h2>
          <Badge variant={on ? 'success' : 'neutral'} dot>
            {on ? 'On' : 'Off'}
          </Badge>
        </div>
        <CardDescription>
          Asks for a code from an authenticator app after your password. It applies to every workspace you belong to.
        </CardDescription>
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
              <Button variant="secondary" onClick={() => void regenerate()}>
                Make new codes
              </Button>
            </div>
          </div>
        ) : enrolling ? (
          <MfaEnrol
            start={() => unwrap(client.POST('/api/v1/auth/mfa/setup'))}
            confirm={async (code) => {
              let result;
              try {
                result = await unwrap(client.POST('/api/v1/auth/mfa/enable', { body: { code } }));
              } catch (e) {
                throw new Error(errorMessage(e));
              }
              toast.success('Two-step verification is on.');
              setEnrolling(false);
              setCodes(result.recoveryCodes);
            }}
          />
        ) : (
          <Button onClick={() => setEnrolling(true)}>Set up authenticator app</Button>
        )}
      </div>
    </Card>
  );
}
