/*
 * Typed client for the Company Brain API, generated from openapi.json (ADR 0007).
 * Regenerate after an API change: run the API's integration tests (they export openapi.json),
 * then `pnpm --filter @company-brain/api-client generate`.
 */
import createFetchClient, { type Middleware } from 'openapi-fetch';

import type { components, paths } from './schema';

export type { components, paths };

/** Shorthand for a schema: Schema<'Member'>. */
export type Schema<Name extends keyof components['schemas']> = components['schemas'][Name];

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const raw = document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return raw === undefined ? undefined : decodeURIComponent(raw);
}

/** Sends the CSRF header on state-changing requests, fetching the cookie first if needed. */
const csrf: Middleware = {
  async onRequest({ request }) {
    if (request.method === 'GET' || request.method === 'HEAD') return request;
    if (!readCookie('XSRF-TOKEN')) await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
    const token = readCookie('XSRF-TOKEN');
    if (token) request.headers.set('X-XSRF-TOKEN', token);
    return request;
  },
};

/** A client for the browser, calling this origin's /api proxy with the session cookie. */
export function createApiClient(baseUrl = '') {
  const client = createFetchClient<paths>({ baseUrl, credentials: 'same-origin' });
  client.use(csrf);
  return client;
}
