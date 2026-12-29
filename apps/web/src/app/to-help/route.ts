import type { NextRequest } from 'next/server';

import { BASE_DOMAIN, HELP_PATH_HEADER } from '@/lib/host';

/**
 * /help on the app or console address, sent here by the proxy: the help centre lives on the bare domain. The proxy
 * sets the path asked for in a header it never lets a visitor set, and only under /help, so this can't send anyone elsewhere.
 */
export function GET(request: NextRequest) {
  const asked = request.headers.get(HELP_PATH_HEADER) ?? '/help';
  const path = /^\/help(\/[a-z0-9-]*)?(\?[^#]*)?$/.test(asked) ? asked : '/help';
  const host = request.headers.get('host') ?? BASE_DOMAIN;
  const port = /:(\d+)$/.exec(host)?.[1];
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  return Response.redirect(`${proto}://${BASE_DOMAIN}${port ? `:${port}` : ''}${path}`, 307);
}
