/*
 * The Company Brain API, through this app's own /api route (same origin, so the session and
 * CSRF cookies just work). Every call goes through the generated client, so paths, request
 * bodies and responses are checked against the API's OpenAPI contract at compile time.
 */
import { createApiClient, type Schema } from '@company-brain/api-client';

export const client = createApiClient(typeof window === 'undefined' ? 'http://localhost' : window.location.origin);

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Returns a call's data, or throws an ApiError carrying the API's problem `code` and `detail`. */
/**
 * A workspace that moved to a new address answers its old one with workspace_moved for 90 days (ADR 0041). Send the
 * person to the same page there. Only an address on the page's own base domain is followed.
 */
export function followMove(problem: { code?: string; location?: string }) {
  if (problem.code !== 'workspace_moved' || !problem.location || typeof window === 'undefined') return;
  const to = new URL(problem.location);
  const base = window.location.hostname.split('.').slice(1).join('.');
  if (!base || !to.hostname.endsWith(`.${base}`)) return;
  window.location.replace(`${to.origin}${window.location.pathname}${window.location.search}`);
}

export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: Awaited<typeof call>;
  try {
    result = await call;
  } catch {
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (result.response.ok) return result.data as T;
  const problem = (result.error ?? {}) as { code?: string; detail?: string; message?: string; location?: string };
  followMove(problem);
  // The workspace now requires two-step verification and this person hasn't turned it on (ADR 0033 update).
  if (problem.code === 'mfa_required' && typeof window !== 'undefined' && !window.location.pathname.startsWith('/account/security')) {
    window.location.assign('/account/security?required=1');
  }
  throw new ApiError(
    result.response.status,
    problem.code ?? 'error',
    problem.detail ?? problem.message ?? 'Something went wrong. Try again.',
  );
}

/** Message to show for any error thrown by unwrap(). */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Something went wrong. Check your connection and try again.';
}

// ---- Shapes, from the generated contract -------------------------------------------------------

export type Me = Schema<'Me'>;
export type Workspace = Schema<'Workspace'>;
export type Member = Schema<'Member'>;
export type Invitation = Schema<'Invitation'>;
export type Department = Schema<'Department'>;
export type Team = Schema<'Team'>;
export type PlatformTenant = Schema<'TenantRow'>;
export type InvitationPreview = Schema<'Preview'>;
export type Availability = Schema<'Availability'>;
export type Location = Schema<'Location'>;
export type Profile = Schema<'Profile'>;
export type Inbox = Schema<'Inbox'>;
export type AppNotification = Schema<'Notification'>;
export type NotificationPreference = Schema<'Preference'>;
export type SearchResult = Schema<'SearchResult'>;
export type SearchResults = Schema<'SearchResults'>;
export type SearchType = SearchResult['type'];
export type WikiPageNode = Schema<'WikiPageNode'>;
export type WikiPage = Schema<'WikiPage'>;
export type WikiVersionSummary = Schema<'WikiVersionSummary'>;
export type WikiVersion = Schema<'WikiVersion'>;
export type WikiPageSharing = Schema<'WikiPageSharing'>;
export type WikiGrant = Schema<'WikiGrant'>;
export type WikiComment = Schema<'WikiComment'>;
export type WikiAnalytics = Schema<'WikiAnalytics'>;
export type WikiAccessLevel = WikiPage['access'];
export type WikiWorkspaceAccess = WikiPage['workspaceAccess'];
