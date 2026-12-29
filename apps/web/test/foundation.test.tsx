import { render, screen, waitFor } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { TooltipProvider } from '@company-brain/design-system';

import { classifyHost, safeNext } from '@/lib/host';
import { proxy } from '@/proxy';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/members',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

describe('host classification (mirrors the API)', () => {
  it.each([
    ['localhost:3000', 'root', undefined],
    ['acme.localhost:3000', 'tenant', 'acme'],
    ['ACME.localhost', 'tenant', 'acme'],
    ['admin.localhost', 'platform', undefined],
    ['a.b.localhost', 'unknown', undefined],
    ['evil.example', 'unknown', undefined],
    ['localhost.evil.example', 'unknown', undefined],
    ['', 'unknown', undefined],
  ])('%s → %s', (host, kind, slug) => {
    expect(classifyHost(host)).toEqual(slug ? { kind, slug } : { kind });
  });
});

describe('routing by host', () => {
  const run = (url: string) => proxy(new NextRequest(url, { headers: { host: new URL(url).host } }));

  it('shows the public site on the bare domain', () => {
    expect(run('http://localhost:3000/').headers.get('x-middleware-rewrite')).toContain('/welcome');
    expect(run('http://localhost:3000/work').headers.get('location')).toBe('http://localhost:3000/');
  });

  it('serves the platform console on the admin host only', () => {
    expect(run('http://admin.localhost:3000/anything').headers.get('x-middleware-rewrite')).toContain('/platform');
    expect(run('http://admin.localhost:3000/').headers.get('x-middleware-rewrite')).toBe('http://admin.localhost:3000/platform');
    expect(run('http://admin.localhost:3000/join?token=t1').headers.get('x-middleware-rewrite')).toBe('http://admin.localhost:3000/platform/join?token=t1');
    expect(run('http://app.localhost:3000/platform').headers.get('location')).toBe('http://app.localhost:3000/signin');
  });

  it('lets workspace pages through on the shared address and refuses unknown hosts', () => {
    expect(run('http://app.localhost:3000/w/acme/work').headers.get('x-middleware-next')).toBe('1');
    expect(run('http://acme.localhost:3000/work').headers.get('location')).toBe('http://app.localhost:3000/w/acme/work');
    expect(run('http://a.b.localhost:3000/').status).toBe(404);
  });
});

describe('safe redirect after sign-in', () => {
  it.each([
    ['/work/tasks', '/work/tasks'],
    [null, '/'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
  ])('%s → %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe('members administration', () => {
  const members = [
    { membershipId: 'preview', userId: 'u1', name: 'Alex Morgan', email: 'alex@acme.example', kind: 'member', status: 'active', jobTitle: null, departmentId: null, roles: ['owner'] },
    { membershipId: 'm2', userId: 'u2', name: 'Elif Demir', email: 'elif@partner.example', kind: 'guest', status: 'active', jobTitle: null, departmentId: null, roles: [] },
  ];

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const body = new URL(url, 'http://localhost').pathname.endsWith('/members') ? members : [];
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists people from the API with their access, and is accessible', async () => {
    const { MembersAdmin } = await import('@/components/people/members-admin');
    const { container } = render(
      <TooltipProvider>
        <MembersAdmin />
      </TooltipProvider>,
    );
    await waitFor(() => expect(screen.getByText('Elif Demir')).toBeInTheDocument());
    expect(screen.getByText('Owner')).toBeInTheDocument();
    expect(screen.getByText('Guest')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Invite/ })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
