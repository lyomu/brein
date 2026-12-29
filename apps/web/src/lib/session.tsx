'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from '@/lib/nav';

import { ApiError, client, errorMessage, unwrap, type Me } from './api';
import { currentArea, currentCompany, setStorageScope } from './company';
import { PREVIEW } from './host';
import { clearOffline } from './wiki/offline';

/**
 * signed-out: nobody is signed in on this browser. not-found: the person is signed in but this company isn't one of theirs,
 * or doesn't exist; both look the same (ADR 0052). blocked: a company of theirs that its own rules won't open yet.
 */
type SessionState =
  | { status: 'loading' }
  | { status: 'signed-in'; me: Me }
  | { status: 'signed-out' }
  | { status: 'not-found' }
  | { status: 'blocked'; code: string; message: string };

interface SessionContextValue {
  state: SessionState;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Sample person for preview mode and component tests (invented names only). */
export const previewMe: Me = {
  user: { id: 'preview', membershipId: 'preview', name: 'Alex Morgan', email: 'alex@acme.example', kind: 'member', mfaEnabled: false, recoveryCodesRemaining: 0 },
  tenant: { id: 'preview', slug: 'acme', name: 'Acme Inc.', plan: 'trial' },
  roles: ['owner'],
  permissions: ['members.view', 'members.invite', 'members.manage', 'org.manage', 'roles.manage', 'audit.read', 'agents.manage', 'finance.manage', 'crm.manage', 'people.records',
    'ai.use', 'ai.studio', 'agents.run', 'agents.create', 'ai.tools'],
  workspaces: [
    { slug: 'acme', name: 'Acme Inc.', kind: 'member', url: 'http://app.localhost:3000/w/acme', current: true },
    { slug: 'globex', name: 'Globex', kind: 'member', url: 'http://app.localhost:3000/w/globex', current: false },
  ],
};

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>(PREVIEW ? { status: 'signed-in', me: previewMe } : { status: 'loading' });

  const refresh = useCallback(async () => {
    if (PREVIEW) return;
    const signedIn = (me: Me) => {
      setStorageScope(me.tenant.id, me.user.id); // saved browser data is kept per company and person
      setState({ status: 'signed-in', me });
    };
    try {
      signedIn(await unwrap(client.GET('/api/v1/auth/me')));
      return;
    } catch (e) {
      // A suspended company answers 403 to its members; anything else means this company isn't open in this session.
      if (e instanceof ApiError && e.status === 403 && e.code !== 'mfa_required') {
        setState({ status: 'blocked', code: e.code, message: errorMessage(e) });
        return;
      }
    }
    setStorageScope(null, null);
    // A support session has nothing to open: once its path stops answering, it has ended.
    if (currentArea() === 's') {
      setState({ status: 'signed-out' });
      return;
    }
    const company = currentCompany();
    // Signed in on the shared address, but this company isn't open yet: open it under its own rules (ADR 0052 point 4).
    const account = await unwrap(client.GET('/api/v1/auth/account')).catch(() => null);
    if (!account) {
      setState({ status: 'signed-out' });
      return;
    }
    if (!company || !account.workspaces.some((w) => w.slug === company)) {
      setState({ status: 'not-found' });
      return;
    }
    try {
      await unwrap(client.POST('/api/v1/auth/open', { body: { slug: company } }));
      signedIn(await unwrap(client.GET('/api/v1/auth/me')));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState({ status: 'not-found' });
      else setState({ status: 'blocked', code: e instanceof ApiError ? e.code : 'error', message: errorMessage(e) });
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!PREVIEW) await unwrap(client.POST('/api/v1/auth/logout')).catch(() => undefined);
    await clearOffline(); // nothing from this person stays on a shared browser
    window.location.assign('/signin');
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <SessionContext.Provider value={{ state, refresh, signOut }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession needs a SessionProvider');
  return ctx;
}

/** The session, or null outside a SessionProvider (the gallery, component tests). */
export function useOptionalSession() {
  return useContext(SessionContext);
}

/**
 * The signed-in person, or the preview sample when rendered outside a session (component
 * tests, the gallery). Shell components use this so they render anywhere.
 */
export function useMe(): Me {
  const ctx = useContext(SessionContext);
  return ctx?.state.status === 'signed-in' ? ctx.state.me : previewMe;
}

export function useSignOut() {
  const ctx = useContext(SessionContext);
  return ctx?.signOut ?? (async () => undefined);
}

export function can(me: Me, permission: string) {
  return me.permissions.includes(permission);
}

/** Renders the app only for a signed-in member; sends everyone else to sign in. */
export function SessionGate({ children }: { children: React.ReactNode }) {
  const { state } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (state.status !== 'signed-out') return;
    // A support session that ended (revoked, left or out of time) has nobody to sign in as (ADR 0041 decision 32).
    if (sessionStorage.getItem('cb.support-session')) {
      sessionStorage.removeItem('cb.support-session');
      router.replace('/support/enter?ended=1');
      return;
    }
    // The full address, company included, so sign-in comes back to this company.
    router.replace(`/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [state.status, router]);

  // Past the owner's deadline, someone without two-step verification may only set it up (ADR 0033 update).
  const mfaBlocked = state.status === 'signed-in' && !!state.me.mfaNotice?.blocked;
  useEffect(() => {
    if (mfaBlocked && !pathname.startsWith('/account/security')) router.replace('/account/security?required=1');
  }, [mfaBlocked, pathname, router]);

  if (state.status === 'not-found' || state.status === 'blocked') return <Unavailable state={state} />;
  if (state.status !== 'signed-in') {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground" role="status">
        Loading your workspace…
      </div>
    );
  }
  return <>{children}</>;
}

/** A company that can't be shown: the same page whether it doesn't exist or isn't the person's (ADR 0052). */
function Unavailable({ state }: { state: { status: 'not-found' } | { status: 'blocked'; code: string; message: string } }) {
  const notFound = state.status === 'not-found';
  // Rules that a fresh sign-in can satisfy: a password, single sign-on or two-step verification.
  const signInAgain = !notFound && ['password_required', 'sso_required', 'sso_requires_two_step', 'mfa_required'].includes(state.code);
  const next = typeof window === 'undefined' ? '/' : window.location.pathname;
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-sm space-y-3 text-center">
        <h1 className="text-lg font-semibold">{notFound ? 'Nothing here' : 'This workspace can’t open yet'}</h1>
        <p className="text-sm text-muted-foreground">
          {notFound ? 'There’s no workspace at this address, or you aren’t a member of it.' : state.message}
        </p>
        <p className="text-sm">
          {signInAgain ? (
            <a className="underline" href={`/signin?next=${encodeURIComponent(next)}`}>
              Sign in again
            </a>
          ) : (
            <a className="underline" href="/signin">
              Your workspaces
            </a>
          )}
        </p>
      </div>
    </main>
  );
}
