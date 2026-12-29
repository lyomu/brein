/** Mirrors the API's RequestHost: what a host name points at. */
export type HostKind = 'root' | 'platform' | 'app' | 'unknown';

export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? 'localhost';
export const PLATFORM_SUBDOMAIN = 'admin';
/** The shared address every company uses: app.<domain>/w/<company> (ADR 0052). */
export const APP_SUBDOMAIN = 'app';
/** Set by the proxy on a support session's pages (/s/<company>), which show the same screens as /w/<company>. */
export const AREA_HEADER = 'x-cb-area';
/** The /help address asked for on the app or console host, passed from the proxy to app/to-help. */
export const HELP_PATH_HEADER = 'x-cb-help-path';

/** A host name never names a company (ADR 0052): companies live in paths on the shared address. */
export function classifyHost(rawHost: string | null | undefined): { kind: HostKind } {
  if (!rawHost) return { kind: 'unknown' };
  const host = rawHost.split(':')[0]!.toLowerCase().replace(/\.$/, '');
  const base = BASE_DOMAIN.toLowerCase();
  if (host === base) return { kind: 'root' };
  if (!host.endsWith(`.${base}`)) return { kind: 'unknown' };
  const label = host.slice(0, -(base.length + 1));
  if (!label || label.includes('.')) return { kind: 'unknown' };
  if (label === PLATFORM_SUBDOMAIN) return { kind: 'platform' };
  if (label === APP_SUBDOMAIN) return { kind: 'app' };
  return { kind: 'unknown' };
}

/**
 * Preview mode (pnpm dev:preview) shows the app shell with sample data and no backend,
 * for design reviews. It is never enabled in a production build.
 */
export const PREVIEW = process.env.NEXT_PUBLIC_PREVIEW === '1';

/** Only same-site paths, so a ?next= link can't send someone to another site after sign-in. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  return next;
}
