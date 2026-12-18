import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { PageView } from '@/components/wiki/page-view';
import { ShareDialog } from '@/components/wiki/share-dialog';
import { WikiHome } from '@/components/wiki/wiki-home';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const now = new Date().toISOString();
  const node = (id: string, title: string, parentId: string | null, visibility = 'workspace') => ({
    id, title, parentId, position: 1, visibility, updatedAt: now,
  });
  const page = (access: string) => ({
    id: 'p-2', title: 'Time off', parentId: 'p-1', path: [{ id: 'p-1', title: 'Handbook' }], access,
    workspaceAccess: 'editor', state: null, stateSeq: 0, updates: [], children: [], createdBy: 'Amara Okafor',
    createdAt: now, updatedBy: null, updatedAt: now, archived: false, locked: state.locked, lockedBy: state.locked ? 'Kofi Mensah' : null,
    favourite: false, notifyMode: 'comments',
  });
  const state = {
    locked: false,
    access: 'editor',
    routes: {} as Record<string, unknown>,
    calls: [] as { method: string; path: string; body?: unknown }[],
  };
  state.routes = {
    'GET /api/v1/wiki/pages': [node('p-1', 'Handbook', null), node('p-2', 'Time off', 'p-1'), node('p-3', 'Board notes', null, 'private')],
    'GET /api/v1/wiki/trash': [],
    'POST /api/v1/wiki/pages': node('new-1', '', null),
    'GET /api/v1/wiki/pages/p-1/sharing': {
      workspaceAccess: 'editor', access: 'owner',
      grants: [{ subjectType: 'membership', subjectId: 'm-1', name: 'Amara Okafor', relation: 'owner' }],
    },
    'GET /api/v1/members': [{ membershipId: 'm-2', userId: 'u-2', name: 'Kofi Mensah', email: 'k@x.example', kind: 'member', status: 'active', roles: [], jobTitle: null, departmentId: null, managerId: null, locationId: null }],
    'GET /api/v1/teams': [{ id: 't-1', departmentId: 'd-1', name: 'Payroll', memberIds: [] }],
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    const method = req?.method ?? init?.method ?? 'GET';
    const text = req ? await req.clone().text() : undefined;
    const body = text ? JSON.parse(text) : undefined;
    state.calls.push({ method, path, body });
    const key = `${method} ${path}`;
    const found = key === 'GET /api/v1/wiki/pages/p-2' ? page(state.access) : key.startsWith('PUT') ? body : state.routes[key];
    if (found === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(found), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return state;
});

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/knowledge/wiki',
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  api.calls = [];
  api.access = 'editor';
  api.locked = false;
  push.mockReset();
});

describe('wiki home', () => {
  it('shows pages as a tree, marks private ones, and opens new pages', async () => {
    const { container } = render(<WikiHome />);
    const tree = await screen.findByRole('tree', { name: 'Pages' });
    expect(within(tree).getByRole('link', { name: 'Board notes' })).toHaveAttribute('href', '/knowledge/wiki/p-3');
    expect(within(tree).queryByRole('link', { name: 'Time off' })).not.toBeInTheDocument();
    await userEvent.click(within(tree).getByRole('button', { name: 'Expand Handbook' }));
    expect(within(tree).getByRole('link', { name: 'Time off' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /New page/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/knowledge/wiki/new-1'));
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('a wiki page', () => {
  const renderPage = () =>
    render(
      <TooltipProvider>
        <PageView pageId="p-2" />
      </TooltipProvider>,
    );

  it('gives editors an editable page and title, with formatting on selected text', async () => {
    const { container } = renderPage();
    const body = await screen.findByLabelText('Page content');
    await waitFor(() => expect(body).toHaveAttribute('contenteditable', 'true'));
    // The formatting toolbar only appears over selected text.
    expect(screen.queryByRole('toolbar', { name: 'Formatting', hidden: true })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Page title' })).toHaveValue('Time off');
    expect(screen.getByRole('textbox', { name: 'Page title' })).not.toHaveAttribute('readonly');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Handbook');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has a 40px page title, a header of page actions and counts the visit', async () => {
    renderPage();
    const title = await screen.findByRole('textbox', { name: 'Page title' });
    expect(title).toHaveClass('text-page-title');
    expect(title).toHaveAttribute('placeholder', 'New page');
    for (const name of ['Copy link', 'Add to favourites', 'Comments', 'More page actions']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: /Share/ })).toBeInTheDocument();
    expect(screen.getByText(/^Edited just now/)).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/api/v1/wiki/pages/p-2/view')).toBe(true));
  });

  it('stars a page', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add to favourites' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/wiki/pages/p-2/favourite')).toBe(true));
  });

  it('shows a locked page as read-only, with who locked it and a way to unlock', async () => {
    api.locked = true;
    renderPage();
    expect(await screen.findByText(/This page is locked by Kofi Mensah/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Page title' })).toHaveAttribute('readonly');
    expect(await screen.findByLabelText('Page content')).toHaveAttribute('contenteditable', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE' && c.path === '/api/v1/wiki/pages/p-2/lock')).toBe(true));
  });

  it('is read-only for someone who can only view', async () => {
    api.access = 'viewer';
    renderPage();
    expect(await screen.findByText(/You can view/)).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Formatting', hidden: true })).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Page content')).toHaveAttribute('contenteditable', 'false');
    expect(screen.getByRole('textbox', { name: 'Page title' })).toHaveAttribute('readonly');
  });
});

describe('sharing a page', () => {
  it('lets an owner add a team, choose its access, and save', async () => {
    const saved = vi.fn();
    render(<ShareDialog open onOpenChange={() => {}} pageId="p-1" onSaved={saved} />);
    await screen.findByText('Amara Okafor');
    await userEvent.click(await screen.findByRole('combobox', { name: 'Add a person or team' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Payroll (team)' }));
    expect(screen.getByRole('list', { name: 'People and teams with access' })).toHaveTextContent('Payroll');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    const put = api.calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe('/api/v1/wiki/pages/p-1/sharing');
    expect(put?.body).toMatchObject({
      workspaceAccess: 'editor',
      includeSubpages: true,
      grants: [
        { subjectType: 'membership', subjectId: 'm-1', relation: 'owner' },
        { subjectType: 'team', subjectId: 't-1', relation: 'editor' },
      ],
    });
  });
});
