/*
 * Talks to the Company Brain API through this app's own /api route (same origin, so the
 * session cookie and CSRF cookie just work). Types mirror the API's JSON; they will be
 * replaced by the generated client once packages/api-client has its OpenAPI file.
 */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function ensureCsrf() {
  if (!readCookie('XSRF-TOKEN')) await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  if (method !== 'GET') await ensureCsrf();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = readCookie('XSRF-TOKEN');
  if (token && method !== 'GET') headers['X-XSRF-TOKEN'] = decodeURIComponent(token);
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.code ?? 'error',
      data?.detail ?? data?.message ?? 'Something went wrong. Try again.',
    );
  }
  return data as T;
}

/** Message to show for any error thrown by api(). */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Something went wrong. Check your connection and try again.';
}

// ---- Shapes returned by the API ----------------------------------------------------------------

export interface Workspace {
  slug: string;
  name: string;
  kind: 'member' | 'guest';
  url: string;
  current: boolean;
}

export interface Me {
  user: { id: string; membershipId: string; name: string; email: string; kind: 'member' | 'guest'; mfaEnabled: boolean };
  tenant: { id: string; slug: string; name: string; plan: string };
  roles: string[];
  permissions: string[];
  workspaces: Workspace[];
}

export interface Member {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  kind: 'member' | 'guest';
  status: 'active' | 'deactivated';
  jobTitle: string | null;
  departmentId: string | null;
  roles: string[];
}

export interface Invitation {
  id: string;
  email: string;
  kind: 'member' | 'guest';
  roleKey: string | null;
  invitedBy: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface Department {
  id: string;
  organisationId: string;
  parentId: string | null;
  name: string;
  members: number;
}

export interface Team {
  id: string;
  departmentId: string;
  name: string;
  memberIds: string[];
}

export interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: 'active' | 'suspended';
  members: number;
  createdAt: string;
  url: string;
}
