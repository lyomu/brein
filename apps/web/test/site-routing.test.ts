// @vitest-environment node
import { NextRequest } from 'next/server';

import { proxy, SITE_PAGES } from '@/proxy';

/** Where the public site is served (ADR 0051): the bare domain only, never a workspace's or the console's address. */

function request(host: string, path: string) {
  return proxy(new NextRequest(new URL(path, `http://${host}`), { headers: { host } }));
}

const rewrittenTo = (res: Response) => res.headers.get('x-middleware-rewrite');

describe('public site routing', () => {
  it('shows the landing page at the bare domain, and sign-up stays at /start', () => {
    expect(new URL(rewrittenTo(request('localhost:3000', '/'))!).pathname).toBe('/welcome');
    expect(rewrittenTo(request('localhost:3000', '/start'))).toBeNull();
    expect(request('localhost:3000', '/start').status).toBe(200);
  });

  it.each(SITE_PAGES)('serves %s on the bare domain', (page) => {
    const res = request('localhost:3000', page === '/product' ? '/product/knowledge' : page);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it.each([...SITE_PAGES, '/welcome'])('keeps %s off a workspace address', (page) => {
    const res = request('acme.localhost:3000', page === '/product' ? '/product/knowledge' : page);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/');
  });

  it('keeps the console host on the console', () => {
    expect(new URL(rewrittenTo(request('admin.localhost:3000', '/security'))!).pathname).toBe('/platform/security');
  });
});
