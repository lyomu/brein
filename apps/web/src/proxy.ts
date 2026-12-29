import { NextResponse, type NextRequest } from 'next/server';

import { AREA_HEADER, classifyHost, HELP_PATH_HEADER, PREVIEW } from '@/lib/host';
import { FRAME_HOSTS } from '@/lib/wiki/embeds';

/*
 * Routes by host (Next.js 16 "proxy", formerly middleware):
 *   localhost            → the public site (/ is app/(site)/welcome, ADR 0051) and sign-up (/start)
 *   admin.localhost      → platform admin (/staff there is app/platform/staff)
 *   app.localhost        → every workspace, at /w/<workspace>, and sign-in (ADR 0052); a support session's /s/<workspace>
 *   <slug>.localhost     → the old per-workspace address: pages move to app.localhost/w/<slug>
 * Anything else is a 404. /gallery stays reachable everywhere for design reviews.
 */

/** The public site's pages (ADR 0051): on the bare domain only. */
export const SITE_PAGES = ['/product', '/how-it-works', '/security', '/faq', '/privacy', '/help'];
const ROOT_PAGES = ['/start', '/gallery', '/workspace-export', '/terms', '/report-abuse', ...SITE_PAGES];
/** Pages of the shared address that belong to no workspace: sign-in and links from emails. Workspace pages are under /w/. */
const APP_PAGES = ['/w', '/signin', '/forgot-password', '/support', '/terms', '/gallery'];

/*
 * Content-Security-Policy with a fresh nonce per request (release gate p6-12, ADR 0036). Scripts run
 * only if they carry the nonce, which Next.js adds to its own scripts when it sees the header on the
 * request. By default the policy is REPORT-ONLY: the browser logs what it would block to
 * /api/csp-report (visible in the web container's log) and nothing breaks. Once a browsing session
 * shows no violations, set CSP_ENFORCE=true on the web container to turn it into a real block.
 */
const ENFORCE = process.env.CSP_ENFORCE === 'true';
const DEV = process.env.NODE_ENV !== 'production';

function policy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${DEV ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'", // component libraries set inline styles; scripts are what matters
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss:", // the chat gateway is another origin, reached by WebSocket
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `frame-src 'self' blob: ${FRAME_HOSTS.join(' ')}`, // wiki embeds from allowed sites only (ADR 0046)
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    ...(ENFORCE ? [] : ['report-uri /api/csp-report']),
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = policy(nonce);
  const header = ENFORCE ? 'content-security-policy' : 'content-security-policy-report-only';
  const forward = new Headers(request.headers);
  forward.delete(AREA_HEADER); // only this proxy says a page is a support session's
  forward.delete(HELP_PATH_HEADER);
  forward.set('x-nonce', nonce);
  forward.set(header, csp);
  const finish = (res: NextResponse) => {
    res.headers.set(header, csp);
    return res;
  };
  const next = () => NextResponse.next({ request: { headers: forward } });
  const rewrite = (url: URL) => NextResponse.rewrite(url, { request: { headers: forward } });
  if (PREVIEW) return finish(next());
  const { kind } = classifyHost(request.headers.get('host'));
  const { pathname } = request.nextUrl;
  const to = (path: string) => rewrite(new URL(path, request.url));
  // The help centre lives on the bare domain only; on the app and console addresses /help goes there. A route
  // handler sends it, because Next turns a proxy redirect to the same port into a relative one, which would loop.
  if ((kind === 'app' || kind === 'platform') && (pathname === '/help' || pathname.startsWith('/help/'))) {
    forward.set(HELP_PATH_HEADER, `${pathname}${request.nextUrl.search}`);
    return finish(to('/to-help'));
  }

  switch (kind) {
    case 'root':
      if (pathname === '/') return finish(to('/welcome'));
      if (ROOT_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return finish(next());
      return NextResponse.redirect(new URL('/', request.url));
    case 'platform':
      if (pathname === '/gallery') return finish(next());
      // /staff in the address bar is app/platform/staff; the query (a link's token) travels with it.
      return finish(to(`/platform${pathname === '/' ? '' : pathname}${request.nextUrl.search}`));
    case 'app':
      if (pathname === '/') return NextResponse.redirect(new URL('/signin', request.url));
      {
        // A support session's pages are the company's own screens, shown under /s/ (ADR 0052 point 9).
        const s = /^\/s\/([^/]+)(\/.*)?$/.exec(pathname);
        if (s) {
          forward.set(AREA_HEADER, 's');
          return finish(to(`/w/${s[1]}${s[2] ?? ''}${request.nextUrl.search}`));
        }
      }
      if (APP_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return finish(next());
      return NextResponse.redirect(new URL('/signin', request.url));
    default:
      return new NextResponse('Not found', { status: 404 });
  }
}

export const config = {
  // Everything except the API proxy, Next internals and static files.
  matcher: ['/((?!api/|_next/|fonts/|icons/|manifest\\.webmanifest|favicon\\.ico|.*\\.(?:png|svg|ico|woff2?)$).*)'],
};
