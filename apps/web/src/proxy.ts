import { NextResponse, type NextRequest } from 'next/server';

import { classifyHost, PREVIEW } from '@/lib/host';

/*
 * Routes by host (Next.js 16 "proxy", formerly middleware):
 *   localhost            → sign-up (/start)
 *   admin.localhost      → platform admin (/platform)
 *   <slug>.localhost     → that workspace's app
 * Anything else is a 404. /gallery stays reachable everywhere for design reviews.
 */

const ROOT_PAGES = ['/start', '/gallery'];
const TENANT_ONLY_BLOCKED = ['/start', '/platform'];

export function proxy(request: NextRequest) {
  if (PREVIEW) return NextResponse.next();
  const { kind } = classifyHost(request.headers.get('host'));
  const { pathname } = request.nextUrl;
  const to = (path: string) => NextResponse.rewrite(new URL(path, request.url));

  switch (kind) {
    case 'root':
      if (pathname === '/') return to('/start');
      if (ROOT_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
      return NextResponse.redirect(new URL('/', request.url));
    case 'platform':
      if (pathname === '/platform' || pathname === '/gallery') return NextResponse.next();
      return to('/platform');
    case 'tenant':
      if (TENANT_ONLY_BLOCKED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
        return NextResponse.redirect(new URL('/', request.url));
      }
      return NextResponse.next();
    default:
      return new NextResponse('Not found', { status: 404 });
  }
}

export const config = {
  // Everything except the API proxy, Next internals and static files.
  matcher: ['/((?!api/|_next/|fonts/|favicon\\.ico|.*\\.(?:png|svg|ico|woff2?)$).*)'],
};
