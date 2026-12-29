'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, EmptyState, Field, Input, List, ListRow, Page, Section, StatGroup, toast } from '@company-brain/design-system';

import { ApiError, errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { platform, type Login } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';

/** Finds one login by its full email address, and helps its owner sign in. Never a search across people. */
export function UsersPage() {
  const { may } = useStaff();
  const [email, setEmail] = useState('');
  const [login, setLogin] = useState<Login | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<StaffAction | null>(null);

  async function find(e?: React.FormEvent) {
    e?.preventDefault();
    setState('loading');
    setError(null);
    try {
      setLogin(await platform.findLogin(email.trim()));
      setState('idle');
    } catch (err) {
      setLogin(null);
      if (err instanceof ApiError && err.status === 404) setState('none');
      else {
        setError(errorMessage(err));
        setState('error');
      }
    }
  }

  const done = (message: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(message);
  };

  return (
    <Page
      title="Users"
      description="Find a login by its full email address: which workspaces it belongs to, and whether it uses two-step sign-in."
      toolbar={
        <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={find}>
          <Field id="login-email" label="Email address" className="w-80">
            <Input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" disabled={state === 'loading'}>
            {state === 'loading' ? 'Finding…' : 'Find'}
          </Button>
        </form>
      }
    >
      {state === 'loading' && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
      {state === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {error}
          <Button size="sm" variant="secondary" onClick={() => void find()}>
            Try again
          </Button>
        </div>
      )}
      {state === 'none' && <EmptyState icon="person_off" title="No login with that email" description="Check the spelling. Only an exact address finds someone." />}
      {state === 'idle' && !login && <EmptyState icon="person_search" title="Look someone up" description="Enter the full email address someone signs in with." />}
      {login && state === 'idle' && (
        <>
          <StatGroup
            stats={[
              { label: 'Name', value: login.name, sub: login.email },
              { label: 'Two-step sign-in', value: login.twoStep ? 'On' : 'Off' },
              { label: 'Last signed in', value: login.lastSignIn ? shortDate(login.lastSignIn) : 'Never' },
              { label: 'Login created', value: shortDate(login.createdAt) },
            ]}
          />
          <Section
            title="Workspaces"
            actions={
              may('WORKSPACE_MANAGE') && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setAction({
                      title: `Sign ${login.name} out everywhere`,
                      description: 'Every session in every workspace ends now. They get an email saying so.',
                      confirmLabel: 'End all sessions',
                      danger: true,
                      run: done('Signed out everywhere.', (r) => platform.endLoginSessions(login.email, r)),
                    })
                  }
                >
                  End all sessions
                </Button>
              )
            }
          >
            {login.workspaces.length === 0 ? (
              <EmptyState icon="domain_disabled" title="In no workspace" description="This login doesn't belong to any workspace now." />
            ) : (
              <List aria-label="Workspaces">
                {login.workspaces.map((w) => (
                  <ListRow
                    key={w.workspaceId}
                    title={
                      <Link href={`/workspaces/${w.workspaceId}`} className="hover:underline">
                        {w.name}
                      </Link>
                    }
                    detail={`${w.slug} · ${w.kind === 'guest' ? 'Guest' : 'Member'}`}
                    meta={<Badge variant={w.status === 'active' ? 'success' : 'neutral'}>{w.status === 'active' ? 'Active' : 'Not active'}</Badge>}
                    actions={
                      may('WORKSPACE_MANAGE') && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setAction({
                                title: `Clear ${login.name}’s sign-in lock in ${w.name}`,
                                description: 'Too many wrong passwords lock an address for 15 minutes. This lifts it now and tells them by email.',
                                confirmLabel: 'Clear lock',
                                run: done('Lock cleared.', (r) => platform.unlock(login.email, w.workspaceId, r)),
                              })
                            }
                          >
                            Clear lock
                          </Button>
                          {w.status === 'active' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setAction({
                                  title: `Send ${login.name} a password reset for ${w.name}`,
                                  description: 'They get a link that works once, for an hour. Their password doesn’t change until they use it.',
                                  confirmLabel: 'Send reset link',
                                  run: done('Reset link sent.', (r) => platform.sendReset(login.email, w.workspaceId, r)),
                                })
                              }
                            >
                              Send reset link
                            </Button>
                          )}
                        </>
                      )
                    }
                  />
                ))}
              </List>
            )}
          </Section>
        </>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}
