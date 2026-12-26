import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import type { Member } from '@/lib/api';
import type { OrgChartNode } from '@/lib/people';
import { MembersAdmin } from '@/components/people/members-admin';
import { buildDepartmentTree, buildOrgTree, OrgChart } from '@/components/people/org-chart';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = { routes: {} as Record<string, unknown>, calls: [] as { method: string; path: string }[], urls: [] as string[] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
    state.calls.push({ method, path });
    state.urls.push(url);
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
  teamIds: [],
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
  api.urls = [];
  return api.calls;
}

const node = (id: string, name: string, managerId: string | null, extra: Partial<OrgChartNode> = {}): OrgChartNode => ({
  membershipId: id, name, jobTitle: null, managerId, departmentId: null, departmentName: null, teamId: null, organisationId: null, photoFileId: null, ...extra,
});

const chart: OrgChartNode[] = [
  node('preview', 'Alex Morgan', null),
  node('a', 'Amara Okafor', 'preview', { jobTitle: 'Head of Operations', departmentId: 'd-ops', departmentName: 'Operations' }),
  node('k', 'Kofi Mensah', 'a', { departmentId: 'd-ops', departmentName: 'Operations' }),
  node('t', 'Tomás Herrera', 'gone'),
];

describe('org chart', () => {
  it('nests reports under their manager, and by department nests departments with their people', () => {
    const tree = buildOrgTree(chart);
    expect(tree.map((n) => n.label)).toEqual(['Alex Morgan', 'Tomás Herrera']);
    expect(tree[0]?.children.map((n) => n.label)).toEqual(['Amara Okafor']);
    expect(tree[0]?.children[0]?.children.map((n) => n.label)).toEqual(['Kofi Mensah']);
    const byDept = buildDepartmentTree(chart, [
      { id: 'd-ops', organisationId: 'o', parentId: null, name: 'Operations', members: 2 },
      { id: 'd-empty', organisationId: 'o', parentId: null, name: 'Empty', members: 0 },
    ]);
    expect(byDept.map((n) => n.label)).toEqual(['Operations', 'No department']);
    expect(byDept[0]?.children.map((n) => n.label)).toEqual(['Amara Okafor', 'Kofi Mensah']);
  });

  it('shows the tree, collapses with the keyboard, finds someone, opens a side card, and is accessible', async () => {
    stubApi({ '/api/v1/org/chart': chart, '/api/v1/departments': [], '/api/v1/organisations': [] });
    const { container } = render(<OrgChart />);
    const tree = await screen.findByRole('tree', { name: 'Org chart' });
    const alex = within(tree).getByRole('treeitem', { name: /^Alex Morgan/ });
    expect(alex).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('1 direct · 2 in total')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    alex.focus();
    fireEvent.keyDown(alex, { key: 'ArrowLeft' });
    expect(alex).toHaveAttribute('aria-expanded', 'false');
    expect(within(tree).queryByRole('treeitem', { name: /^Amara Okafor/ })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Find someone in the chart' }), 'kofi');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await within(tree).findByRole('treeitem', { name: /^Kofi Mensah/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('complementary', { name: 'Selected person' })).getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/people/k');
  });

  it('asks for the chart as of a past date', async () => {
    const calls = stubApi({ '/api/v1/org/chart': chart, '/api/v1/departments': [], '/api/v1/organisations': [] });
    render(<OrgChart />);
    await screen.findByRole('tree', { name: 'Org chart' });
    fireEvent.change(screen.getByLabelText('As of'), { target: { value: '2025-01-31' } });
    expect(await screen.findByText(/A past chart/)).toBeInTheDocument();
    await waitFor(() => expect(api.urls.some((u) => u.includes('/api/v1/org/chart?asOf=2025-01-31'))).toBe(true));
    expect(calls.filter((c) => c.path === '/api/v1/org/chart').length).toBeGreaterThan(1);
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
    expect(screen.queryByText('Deactivated')).not.toBeInTheDocument(); // active people only, until the filter says otherwise
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Everyone' }));
    expect(await screen.findByText('Deactivated')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for Kofi Mensah' }));
    await user.click(await screen.findByRole('menuitem', { name: /Deactivate/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Kofi Mensah?' });
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/api/v1/members/k/deactivate' }));
  });
});
