import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { NotificationPreferences } from '@/components/account/notification-preferences';
import { NotificationBell, timeAgo } from '@/components/notifications/notification-bell';
import { sampleInbox, sampleNotificationPreferences } from '@/lib/sample-data';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = { routes: {} as Record<string, unknown>, calls: [] as { method: string; path: string; body?: unknown }[] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    const method = req?.method ?? init?.method ?? 'GET';
    const text = req ? await req.clone().text() : undefined;
    state.calls.push({ method, path, body: text ? JSON.parse(text) : undefined });
    if (method === 'GET') {
      return new Response(JSON.stringify(state.routes[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (method === 'PUT') return new Response(text ?? '{}', { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return state;
});

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  api.calls = [];
  push.mockReset();
});

describe('relative times', () => {
  it('reads naturally', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(timeAgo('2026-12-18T11:56:00Z', now)).toBe('4 minutes ago');
    expect(timeAgo('2026-12-17T12:00:00Z', now)).toBe('yesterday');
  });
});

describe('notification bell', () => {
  it('shows the unread count, opens the list, and opening one marks it read and follows its link', async () => {
    api.routes = { '/api/v1/notifications': sampleInbox };
    const user = userEvent.setup();
    const { baseElement } = render(
      <TooltipProvider>
        <NotificationBell />
      </TooltipProvider>,
    );
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await user.click(bell);
    const list = await screen.findByRole('list', { name: 'Latest notifications' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(await axeViolations(baseElement)).toEqual([]);

    await user.click(within(list).getByRole('button', { name: /Kofi Mensah now reports to you/ }));
    await waitFor(() => expect(api.calls).toContainEqual(expect.objectContaining({ method: 'POST', path: '/api/v1/notifications/n-2/read' })));
    expect(push).toHaveBeenCalledWith('/people/org-chart');
  });

  it('says when there is nothing new', async () => {
    api.routes = { '/api/v1/notifications': { unread: 0, items: [] } };
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <NotificationBell />
      </TooltipProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('You’re all caught up')).toBeInTheDocument();
  });
});

describe('notification preferences', () => {
  it('lists each type with in-app and email switches, saves a change, and is accessible', async () => {
    api.routes = { '/api/v1/notification-preferences': sampleNotificationPreferences };
    const user = userEvent.setup();
    const { container } = render(<NotificationPreferences />);
    const email = await screen.findByRole('switch', { name: 'Added to a team by email' });
    expect(email).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Your role changed by email' })).toBeChecked();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(email);
    await waitFor(() =>
      expect(api.calls).toContainEqual({
        method: 'PUT',
        path: '/api/v1/notification-preferences/team.added',
        body: { inApp: true, email: true },
      }),
    );
  });
});
