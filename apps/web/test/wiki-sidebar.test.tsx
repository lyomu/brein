import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { ModulePanel } from '@/components/shell/module-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const now = new Date().toISOString();
  const node = (id: string, title: string, parentId: string | null, position: number) => ({
    id, title, parentId, position, visibility: 'workspace', updatedAt: now,
  });
  const pages = [node('p-1', 'Handbook', null, 1), node('p-2', 'Time off', 'p-1', 1), node('p-3', 'Runbooks', null, 2)];
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = req?.method ?? init?.method ?? 'GET';
    const text = req ? await req.clone().text() : undefined;
    const path = new URL(url, 'http://localhost').pathname;
    calls.push({ method, path, body: text ? JSON.parse(text) : undefined });
    const found = `${method} ${path}` === 'GET /api/v1/wiki/pages' ? pages : method === 'POST' && path.endsWith('/pages') ? node('new-1', '', null, 3) : undefined;
    if (found === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(found), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls };
});

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/knowledge/wiki/p-2',
  useRouter: () => ({ push, replace: vi.fn() }),
}));

const wiki = () => api.calls.filter((c) => c.path.startsWith('/api/v1/wiki'));

function panel() {
  return render(
    <TooltipProvider>
      <main>
        <h1>Shell</h1>
        <ModulePanel onOpenCommand={() => {}} />
      </main>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  api.calls.length = 0;
  push.mockReset();
});

describe('Knowledge panel page tree', () => {
  it('lists the wiki pages like folders, opened down to the current page', async () => {
    panel();
    const tree = await screen.findByRole('tree', { name: 'Wiki pages' });
    expect(within(tree).getByRole('link', { name: /Handbook/ })).toHaveAttribute('href', '/knowledge/wiki/p-1');
    expect(within(tree).getByRole('link', { name: /Time off/ })).toHaveAttribute('href', '/knowledge/wiki/p-2');
    const selected = within(tree).getAllByRole('treeitem').filter((i) => i.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveTextContent('Time off');
  });

  it('creates a page from the Pages header and from a row', async () => {
    const user = userEvent.setup();
    panel();
    await screen.findByRole('tree', { name: 'Wiki pages' });
    await user.click(screen.getByRole('button', { name: 'New page' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/knowledge/wiki/new-1'));
    expect(wiki().find((c) => c.method === 'POST')?.body).toMatchObject({ parentId: null });

    await user.click(screen.getByRole('button', { name: 'Add a page inside Runbooks' }));
    await waitFor(() => expect(wiki().filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(wiki().filter((c) => c.method === 'POST')[1]?.body).toMatchObject({ parentId: 'p-3' });
  });

  it('moves a page into another when it is dragged onto it, and reloads the tree', async () => {
    panel();
    const tree = await screen.findByRole('tree', { name: 'Wiki pages' });
    const row = (name: RegExp) => within(tree).getByRole('link', { name }).parentElement as HTMLElement;
    const from = row(/Runbooks/);
    const to = row(/Handbook/);
    to.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
    const data = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(from, { dataTransfer: data });
    for (const type of ['dragOver', 'drop'] as const) {
      const event = createEvent[type](to, { dataTransfer: data });
      Object.defineProperty(event, 'clientY', { value: 50 });
      fireEvent(to, event);
    }
    await waitFor(() => expect(wiki().some((c) => c.method === 'POST' && c.path === '/api/v1/wiki/pages/p-3/move')).toBe(true));
    expect(wiki().find((c) => c.path.endsWith('/move'))?.body).toEqual({ parentId: 'p-1', position: 2 });
    await waitFor(() => expect(wiki().filter((c) => c.method === 'GET' && c.path === '/api/v1/wiki/pages').length).toBeGreaterThan(1));
  });

  it('has no WCAG A/AA violations', async () => {
    panel();
    await screen.findByRole('tree', { name: 'Wiki pages' });
    expect(await axeViolations()).toEqual([]);
  });
});
