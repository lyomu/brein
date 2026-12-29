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

  it.each([...SITE_PAGES, '/welcome', '/start', '/platform'])('keeps %s off the shared address', (page) => {
    const res = request('app.localhost:3000', page === '/product' ? '/product/knowledge' : page);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/signin');
  });

  it('serves workspaces and sign-in on the shared address (ADR 0052)', () => {
    expect(new URL(request('app.localhost:3000', '/').headers.get('location')!).pathname).toBe('/signin');
    for (const page of ['/w/acme', '/w/acme/work/tasks', '/signin', '/w/acme/invite/abc', '/w/acme/reset-password', '/forgot-password']) {
      const res = request('app.localhost:3000', page);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('shows a support session the company’s screens under /s/, marked as support', () => {
    const res = request('app.localhost:3000', '/s/acme/work/projects?x=1');
    expect(new URL(rewrittenTo(res)!).pathname + new URL(rewrittenTo(res)!).search).toBe('/w/acme/work/projects?x=1');
    expect(res.headers.get('x-middleware-request-x-cb-area')).toBe('s');
    // Nobody else can mark a page as support.
    const forged = proxy(new NextRequest(new URL('/w/acme/work', 'http://app.localhost:3000'), { headers: { host: 'app.localhost:3000', 'x-cb-area': 's' } }));
    expect(forged.headers.get('x-middleware-request-x-cb-area')).toBeNull();
  });

  it('answers a company’s old address with not found: a host name never names a company (ADR 0052)', () => {
    for (const path of ['/', '/work/tasks', '/invite/abc', '/reset-password?token=t', '/signin']) {
      const res = request('acme.localhost:3000', path);
      expect(res.status).toBe(404);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('keeps the console host on the console', () => {
    expect(new URL(rewrittenTo(request('admin.localhost:3000', '/security'))!).pathname).toBe('/platform/security');
  });
});
