'use client';

import { useState } from 'react';
import { Button, Field, FormStack, List, ListRow, Page, PasswordInput, Section, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { platform, roleNames } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { RecoveryCodeList } from './sign-in';

export function AccountPage() {
  const { me, reload } = useStaff();
  const [action, setAction] = useState<StaffAction | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const left = me.recoveryCodesLeft;

  return (
    <Page title="My account" description={`${me.name} · ${me.email} · ${roleNames[me.role]}`}>
      <Section title="Security">
        <List>
          <ListRow
            title="Recovery codes"
            detail={me.twoStep ? `${left} of 10 left. Each signs you in once if you lose your authenticator.` : 'Available once two-step verification is on.'}
            actions={
              me.twoStep && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setAction({
                      title: 'Get new recovery codes',
                      description: 'Your old codes stop working. The new ones are shown once.',
                      confirmLabel: 'Get new codes',
                      reason: false,
                      run: async () => {
                        setCodes((await platform.recoveryCodes()).recoveryCodes);
                        await reload();
                      },
                    })
                  }
                >
                  Get new codes
                </Button>
              )
            }
          />
          <ListRow
            title="Other sessions"
            detail="Signs you out on every other device and browser."
            actions={
              <Button size="sm" variant="secondary" onClick={() => platform.endOtherSessions().then(() => toast.success('Signed out everywhere else.'), (e) => toast.error(errorMessage(e)))}>
                Sign out elsewhere
              </Button>
            }
          />
        </List>
        {codes && (
          <div className="max-w-sm space-y-2">
            <p className="text-sm text-body">Save these now. They won’t be shown again.</p>
            <RecoveryCodeList codes={codes} />
          </div>
        )}
      </Section>
      <ChangePassword />
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Section title="Password" description="Changing it signs you out everywhere else.">
      <form
        className="max-w-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await platform.changePassword(current, next);
            setCurrent('');
            setNext('');
            toast.success('Password changed.');
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FormStack>
          <Field id="current-password" label="Current password">
            <PasswordInput id="current-password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field id="new-password" label="New password" hint="At least 12 characters.">
            <PasswordInput id="new-password" required minLength={12} autoComplete="new-password" aria-describedby="new-password-hint" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <FormError message={error} />
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </Button>
          </div>
        </FormStack>
      </form>
    </Section>
  );
}
