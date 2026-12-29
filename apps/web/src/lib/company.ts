/*
 * The shared address (ADR 0052): every company's pages live under /w/<company>, and its API calls under
 * /api/v1/w/<company>/... The company in a path is only a request; the API checks membership on every call.
 *
 * Pages, links and API addresses in the code are written without the company (/work/tasks, /api/v1/files/1).
 * These helpers add it, from the page the browser is on, so each tab talks to the company it shows.
 */

/** Company names as sign-up allows them (the API's SlugRules). */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Pages that belong to no company: sign-in and its steps, links from emails that name their own company, the public pages. */
const OUTSIDE = [
  '/w/', '/s/', '/api/', '/_next/', '/signin', '/start', '/forgot-password', '/reset-password', '/invite/', '/event-invite/',
  '/support/enter', '/terms', '/report-abuse', '/workspace-export', '/gallery', '/welcome', '/product', '/how-it-works',
  '/security', '/faq', '/privacy', '/platform', '/icons/', '/fonts/', '/manifest.webmanifest', '/favicon.ico',
];

/**
 * API calls about the person, not a company: signing in, the account, and public or platform calls. A link from an email
 * (an invitation, a password reset, an event invitation) opens under its company's path, so its calls carry the company.
 */
const ACCOUNT_API = [
  '/api/v1/auth/login', '/api/v1/auth/logout', '/api/v1/auth/account', '/api/v1/auth/open', '/api/v1/auth/csrf', '/api/v1/auth/mfa/verify',
  '/api/v1/auth/signup', '/api/v1/auth/handoff', '/api/v1/auth/password/forgot',
  '/api/v1/auth/subdomains/', '/api/v1/auth/sso/discover', '/api/v1/public/', '/api/v1/platform/', '/api/v1/export-links/',
  '/api/v1/support/enter',
];

/** The company a path names (/w/acme/work -> acme), or null. */
export function companyOf(pathname: string | null | undefined): string | null {
  const m = /^\/w\/([^/?#]+)/.exec(pathname ?? '');
  return m && SLUG.test(m[1]!) ? m[1]! : null;
}

/** The company this tab is showing, from its address; null outside a company's pages or on the server. */
export function currentCompany(): string | null {
  return typeof window === 'undefined' ? null : companyOf(window.location.pathname);
}

/** The path without its company: /w/acme/work/tasks -> /work/tasks, /w/acme -> /. Other paths are unchanged. */
export function withoutCompany(pathname: string): string {
  const company = companyOf(pathname);
  if (!company) return pathname;
  const rest = pathname.slice(`/w/${company}`.length);
  return rest === '' ? '/' : rest;
}

/** Whether a link inside the app points at a company page (and so needs the company in front). */
function isCompanyPage(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  if (href === '/') return true;
  return !OUTSIDE.some((p) => href === p.replace(/\/$/, '') || href.startsWith(p.endsWith('/') ? p : `${p}/`) || href.startsWith(`${p}?`));
}

/** A page of the given company: companyPath('acme', '/work') -> /w/acme/work. */
export function companyPath(company: string, href: string): string {
  if (!isCompanyPage(href)) return href;
  return href === '/' ? `/w/${company}` : href.startsWith('/?') || href.startsWith('/#') ? `/w/${company}${href.slice(1)}` : `/w/${company}${href}`;
}

/** A page of the company this tab is showing; unchanged outside a company. */
export function pagePath(href: string, company: string | null = currentCompany()): string {
  return company ? companyPath(company, href) : href;
}

/** An API address for the company this tab is showing: /api/v1/files/1 -> /api/v1/w/acme/files/1. */
export function apiUrl(url: string, company: string | null = currentCompany()): string {
  if (!company || !url.startsWith('/api/v1/') || url.startsWith('/api/v1/w/')) return url;
  if (!url.startsWith('/api/v1/public/events/') && ACCOUNT_API.some((p) => url === p || url.startsWith(p.endsWith('/') ? p : `${p}/`) || url.startsWith(`${p}?`))) return url;
  return `/api/v1/w/${company}${url.slice('/api/v1'.length)}`;
}

/**
 * Saved data in the browser is kept per company and person (ADR 0052 point 10), because every company shares one
 * address and so one browser store. The session sets the scope once the person and company are known.
 */
let scope: string | null = null;

export function setStorageScope(tenantId: string | null, userId: string | null) {
  scope = tenantId && userId ? `${tenantId}:${userId}` : null;
}

/** A browser storage key for this company and person: cb.draft -> cb.draft@<tenant>:<user>. */
export function scopedKey(key: string): string {
  return scope ? `${key}@${scope}` : key;
}
