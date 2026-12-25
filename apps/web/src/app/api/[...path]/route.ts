import type { NextRequest } from 'next/server';

/*
 * Forwards /api/* to the Company Brain API. The browser only ever talks to this origin, so
 * cookies stay first-party and per subdomain; the API learns which workspace the request is for
 * from X-Forwarded-Host, which this proxy always sets from the real Host header.
 */

const API_URL = process.env.API_URL ?? 'http://localhost:8080';
const REQUEST_HEADERS = ['cookie', 'content-type', 'accept', 'x-xsrf-token', 'user-agent', 'x-request-id', 'x-forwarded-for'];
const RESPONSE_HEADERS = ['content-type', 'cache-control', 'location', 'x-request-id', 'content-disposition', 'x-content-type-options', 'content-security-policy'];

export const dynamic = 'force-dynamic';

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const target = `${API_URL}/api/${path.map(encodeURIComponent).join('/')}${url.search}`;

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('x-forwarded-host', req.headers.get('host') ?? url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    return Response.json(
      { status: 502, code: 'api_unreachable', detail: 'Company Brain is starting up or unreachable. Try again shortly.' },
      { status: 502 },
    );
  }

  const out = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = res.headers.get(name);
    if (value) out.set(name, value);
  }
  for (const cookie of res.headers.getSetCookie()) out.append('set-cookie', cookie);
  return new Response(res.body, { status: res.status, headers: out });
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT };
