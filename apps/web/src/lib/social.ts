import { makeCall } from './api-call';
import { APP_SUBDOMAIN, BASE_DOMAIN } from './host';

/* Google and Microsoft login (ADR 0053). Every call is the person's own, on the shared address, never a company's. */
const call = makeCall('/api/v1/auth/social');
const auth = makeCall('/api/v1/auth');

export type Provider = 'google' | 'microsoft';
export const providerLabel = (p: string) => (p === 'microsoft' ? 'Microsoft' : 'Google');

export interface Linked { provider: Provider; email: string; createdAt: string; lastUsedAt: string | null }
export interface SignInMethods { hasPassword: boolean; linked: Linked[]; available: Provider[] }

/** The providers this install has set up; a button without settings is never shown. */
export const socialProviders = () => call<{ providers: Provider[] }>('GET', '/providers').then((r) => r.providers).catch(() => [] as Provider[]);

export const signInMethods = () => call<SignInMethods>('GET', '/logins');
export const unlinkLogin = (p: Provider) => call<void>('DELETE', `/logins/${p}`);
/** Starts linking from My account; the provider sends the browser back to {@code next}. */
export const startLink = (p: Provider, next: string) => call<{ url: string }>('POST', `/${p}/link`, { next });

/** Password sign-in that also links the Google or Microsoft login this browser was just asked to confirm. */
export const signInAndLink = (email: string, password: string) =>
  auth<{ mfaRequired: boolean; linkProblem: string | null }>('POST', '/login', { email, password, link: true });

/** Where a "Continue with …" button goes. Sign-up starts on the public site, so it names the shared address in full. */
export function startUrl(
  p: Provider,
  purpose: 'signin' | 'signup' | 'invite',
  extra: Record<string, string | null | undefined> = {},
): string {
  const q = new URLSearchParams({ purpose });
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const path = `/api/v1/auth/social/${p}/start?${q.toString()}`;
  if (purpose !== 'signup' || typeof window === 'undefined') return path;
  const { protocol, port } = window.location;
  return `${protocol}//${APP_SUBDOMAIN}.${BASE_DOMAIN}${port ? `:${port}` : ''}${path}`;
}

/** What a "?social=" answer from the server means, in words. */
export function socialMessage(reason: string | null, provider: string | null, email?: string | null): string | null {
  const who = providerLabel(provider ?? 'google');
  switch (reason) {
    case null:
    case '':
    case 'done':
    case 'code':
    case 'linked':
      return null;
    case 'link':
      return `${email ?? 'That email'} already has a Company Brain account. Sign in with its password once to link ${who}.`;
    case 'no-account':
      return `No account uses that ${who} login yet. Sign up, or sign in and link ${who} in My account.`;
    case 'cancelled':
      return `${who} sign-in was cancelled.`;
    case 'unverified':
      return `${who} hasn’t confirmed that account’s email. Sign up with your email and a password, then link ${who} in My account.`;
    case 'wrong_email':
      return `This invitation is for a different address. Use the ${who} account with the invited address.`;
    case 'use_password':
      return `You already have a Company Brain account. Accept with its password, then link ${who} in My account.`;
    case 'login_in_use':
      return `That ${who} account is already linked to another Company Brain account.`;
    case 'provider_already_linked':
      return `Your account already has a ${who} account linked. Unlink it first.`;
    case 'already_member':
      return 'You’re already in this workspace.';
    case 'signup_closed':
      return 'Sign-up is closed for now.';
    default:
      return `${who} sign-in didn’t work. Try again.`;
  }
}
