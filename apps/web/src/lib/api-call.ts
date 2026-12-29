/*
 * One small fetch wrapper for the newer modules (planning, meetings, operations, chat, integrations):
 * JSON in and out, the CSRF header on writes, and the API's own error text. Same behaviour as the
 * hand-written helpers in lib/work.ts and lib/calendar.ts.
 */
import { ApiError, followMove } from './api';
import { csrfToken } from './assistant';
import { PREVIEW } from './host';
import { apiUrl } from '@/lib/company';

export function makeCall(base: string) {
  return async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = method === 'GET' ? undefined : await csrfToken();
    let r: Response;
    try {
      r = await fetch(apiUrl(`${base}${path}`), {
        method,
        credentials: 'same-origin',
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { 'x-xsrf-token': token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
    }
    if (!r.ok) {
      const problem = (await r.json().catch(() => ({}))) as { code?: string; detail?: string; location?: string };
      followMove(problem);
      throw new ApiError(r.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
    }
    return (r.status === 204 ? undefined : await r.json()) as T;
  };
}

/** In preview mode (no API) a list loads as the fallback. */
export const preview = <T>(fallback: T, real: () => Promise<T>) => (PREVIEW ? Promise.resolve(fallback) : real());

export const asList = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
