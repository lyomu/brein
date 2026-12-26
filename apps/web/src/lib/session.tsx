'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { client, unwrap, type Me } from './api';
import { PREVIEW } from './host';
import { clearOffline } from './wiki/offline';

type SessionState = { status: 'loading' } | { status: 'signed-in'; me: Me } | { status: 'signed-out' };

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
  permissions: ['members.view', 'members.invite', 'members.manage', 'org.manage', 'roles.manage', 'audit.read', 'agents.manage', 'finance.manage', 'crm.manage', 'people.records'],
  workspaces: [
    { slug: 'acme', name: 'Acme Inc.', kind: 'member', url: 'http://acme.localhost:3000', current: true },
    { slug: 'globex', name: 'Globex', kind: 'member', url: 'http://globex.localhost:3000', current: false },
  ],
};

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>(PREVIEW ? { status: 'signed-in', me: previewMe } : { status: 'loading' });

  const refresh = useCallback(async () => {
    if (PREVIEW) return;
    try {
      setState({ status: 'signed-in', me: await unwrap(client.GET('/api/v1/auth/me')) });
    } catch {
      // Not signed in here (401), or the workspace is suspended (403): either way, sign in.
      setState({ status: 'signed-out' });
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
    router.replace(`/signin?next=${encodeURIComponent(pathname)}`);
  }, [state.status, router, pathname]);

  // Past the owner's deadline, someone without two-step verification may only set it up (ADR 0033 update).
  const mfaBlocked = state.status === 'signed-in' && !!state.me.mfaNotice?.blocked;
  useEffect(() => {
    if (mfaBlocked && !pathname.startsWith('/account/security')) router.replace('/account/security?required=1');
  }, [mfaBlocked, pathname, router]);

  if (state.status !== 'signed-in') {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground" role="status">
        Loading your workspace…
      </div>
    );
  }
  return <>{children}</>;
}
