import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import type { Member } from '@/lib/api';
import { MembersAdmin } from '@/components/people/members-admin';
import { buildOrgTree, OrgChart } from '@/components/people/org-chart';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = { routes: {} as Record<string, unknown>, calls: [] as { method: string; path: string }[] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
    state.calls.push({ method, path });
    if (method !== 'GET') return new Response(null, { status: 204 });
    return new Response(JSON.stringify(state.routes[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return state;
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/people/org-chart',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const person = (id: string, name: string, extra: Partial<Member> = {}): Member => ({
  membershipId: id,
  userId: `u-${id}`,
  name,
  email: `${id}@acme.example`,
  kind: 'member',
  status: 'active',
  jobTitle: null,
  departmentId: null,
  managerId: null,
  locationId: null,
  roles: ['member'],
  ...extra,
});

const people: Member[] = [
  person('preview', 'Alex Morgan', { roles: ['owner'] }),
  person('a', 'Amara Okafor', { managerId: 'preview', jobTitle: 'Head of Operations' }),
  person('k', 'Kofi Mensah', { managerId: 'a' }),
  person('t', 'Tomás Herrera', { managerId: 'gone' }),
  person('x', 'Hana S.', { managerId: 'preview', status: 'deactivated' }),
  person('g', 'Elif Demir', { kind: 'guest', roles: [] }),
];

function stubApi(routes: Record<string, unknown>) {
  api.routes = routes;
  api.calls = [];
  return api.calls;
}

describe('org chart', () => {
  it('nests reports under their manager and leaves out guests and deactivated people', () => {
    const tree = buildOrgTree(people);
    expect(tree.map((n) => n.member.name)).toEqual(['Alex Morgan', 'Tomás Herrera']);
    expect(tree[0]?.reports.map((n) => n.member.name)).toEqual(['Amara Okafor']);
    expect(tree[0]?.reports[0]?.reports.map((n) => n.member.name)).toEqual(['Kofi Mensah']);
  });

  it('shows the tree, collapses a team, and is accessible', async () => {
    stubApi({ '/api/v1/members': people, '/api/v1/locations': [] });
    const { container } = render(<OrgChart />);
    const reports = await screen.findByRole('list', { name: 'Reports to Alex Morgan' });
    expect(within(reports).getByText('Amara Okafor')).toBeInTheDocument();
    expect(screen.getByText('1 direct · 2 in total')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Hide Alex Morgan’s team' }));
    expect(screen.queryByRole('list', { name: 'Reports to Alex Morgan' })).not.toBeInTheDocument();
  });
});

describe('members actions', () => {
  it('offers actions on other people only, and deactivating asks first', async () => {
    const calls = stubApi({ '/api/v1/members': people, '/api/v1/departments': [], '/api/v1/locations': [] });
        const { container } = render(
      <TooltipProvider>
        <MembersAdmin />
      </TooltipProvider>,
    );
    await screen.findByText('Kofi Mensah');
    expect(screen.queryByRole('button', { name: 'Actions for Alex Morgan' })).not.toBeInTheDocument();
    expect(screen.getByText('Deactivated')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for Kofi Mensah' }));
    await user.click(await screen.findByRole('menuitem', { name: /Deactivate/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Kofi Mensah?' });
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/api/v1/members/k/deactivate' }));
  });
});
