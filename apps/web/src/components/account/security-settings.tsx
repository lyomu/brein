'use client';

import { useState } from 'react';
import { Badge, Button, Card, CardDescription, CardHeader, toast } from '@company-brain/design-system';

import { MfaEnrol } from '@/components/auth/mfa-enrol';
import { client, errorMessage, unwrap } from '@/lib/api';
import { useMe, useSession } from '@/lib/session';

export function SecuritySettings() {
  const me = useMe();
  const { refresh } = useSession();
  const [enrolling, setEnrolling] = useState(false);
  const on = me.user.mfaEnabled;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-semibold text-foreground">Two-step verification</h2>
          <Badge variant={on ? 'success' : 'neutral'} dot>
            {on ? 'On' : 'Off'}
          </Badge>
        </div>
        <CardDescription>
          Asks for a code from an authenticator app after your password. It applies to every workspace you belong to.
        </CardDescription>
      </CardHeader>
      <div>
        {on ? (
          <p className="text-sm text-muted-foreground">You’ll be asked for a code each time you sign in.</p>
        ) : enrolling ? (
          <MfaEnrol
            start={() => unwrap(client.POST('/api/v1/auth/mfa/setup'))}
            confirm={async (code) => {
              try {
                await unwrap(client.POST('/api/v1/auth/mfa/enable', { body: { code } }));
              } catch (e) {
                throw new Error(errorMessage(e));
              }
              toast.success('Two-step verification is on.');
              setEnrolling(false);
              await refresh();
            }}
          />
        ) : (
          <Button onClick={() => setEnrolling(true)}>Set up authenticator app</Button>
        )}
      </div>
    </Card>
  );
}
