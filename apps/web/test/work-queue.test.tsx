import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { WorkQueuePage } from '@/components/work/work-queue';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as string[], items: [] as unknown[] }));
// Outside a session, useMe returns the preview person, which the shell needs.
vi.mock('@/lib/realtime', () => ({ useRealtimeEvent: () => undefined }));
vi.mock('next/navigation', () => ({ usePathname: () => '/work/inbox', useRouter: () => ({ push: vi.fn() }) }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push(`${method} ${url}`);
    if (url.includes('/inbox/counts')) return json({ inbox: 3, reviews: 1, drafts: 2 });
    if (url.includes('/inbox?view=')) {
      const view = new URL(url, 'http://x').searchParams.get('view');
      return json({ view, items: state.items, counts: { inbox: 3, reviews: 1, drafts: 2 } });
    }
    if (url.includes('/notifications/')) return new Response(null, { status: 204 });
    return json({});
  }) as typeof fetch;
});

const now = new Date().toISOString();
const inboxItems = [
  { category: 'task', kind: 'task', id: 't1', title: 'INB-1 Write the brief', detail: 'Launch · In progress', link: '/work/projects/p1?task=t1', at: now, due: '2026-12-24' },
  { category: 'approval', kind: 'leave', id: 'l1', title: 'Kofi Mensah asks for annual leave', detail: '2026-12-28 to 2026-12-29 · 2 days', link: '/operations/people?tab=leave', at: now, due: null },
  { category: 'mention', kind: 'mention', id: 'n1', title: 'Tomas Herrera mentioned you in #general', detail: 'Tomas Herrera', link: '/communication/channels?c=c1', at: now, due: null },
];

describe('Work Inbox', () => {
  beforeEach(() => {
    state.calls = [];
    state.items = inboxItems;
  });

  it('lists what needs you, each item linking to its source, with no accessibility problems', async () => {
    const { container } = render(<WorkQueuePage view="inbox" />);
    expect(await screen.findByRole('link', { name: 'INB-1 Write the brief' })).toHaveAttribute('href', '/work/projects/p1?task=t1');
    expect(screen.getByRole('link', { name: 'Kofi Mensah asks for annual leave' })).toHaveAttribute('href', '/operations/people?tab=leave');
    expect(screen.getByText(/Task · Launch · In progress · due 2026-12-24/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('marks a mention read', async () => {
    render(<WorkQueuePage view="inbox" />);
    await userEvent.click(await screen.findByRole('button', { name: /Mark read: Tomas Herrera mentioned you/ }));
    await waitFor(() => expect(state.calls).toContain('POST /api/v1/notifications/n1/read'));
  });

  it('says so when nothing needs you', async () => {
    state.items = [];
    const { container } = render(<WorkQueuePage view="inbox" />);
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Reviews', () => {
  it('shows only decisions waiting on you, with no accessibility problems', async () => {
    state.items = [inboxItems[1], { category: 'review', kind: 'wiki_suggestion', id: 's1', title: 'Review a suggested edit to “Handbook”', detail: 'Suggested by Priya Raman', link: '/knowledge/wiki/w1', at: now, due: null }];
    const { container } = render(<WorkQueuePage view="reviews" />);
    expect(await screen.findByRole('link', { name: 'Review a suggested edit to “Handbook”' })).toHaveAttribute('href', '/knowledge/wiki/w1');
    expect(screen.getByRole('heading', { name: 'Reviews' })).toBeInTheDocument();
    expect(state.calls).toContain('GET /api/v1/inbox?view=reviews');
    expect(screen.queryByRole('button', { name: /Mark read/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Inbox badge', () => {
  it('shows the real count beside Inbox in the Work panel', async () => {
    const { ModulePanel } = await import('@/components/shell/module-panel');
    render(
      <TooltipProvider>
        <main>
          <h1>Shell</h1>
          <ModulePanel onOpenCommand={() => {}} />
        </main>
      </TooltipProvider>,
    );
    const nav = screen.getByRole('navigation', { name: 'Work navigation' });
    const inbox = within(nav).getByRole('link', { name: /Inbox/ });
    expect(await within(inbox).findByText('3')).toBeInTheDocument();
    expect(inbox).toHaveAccessibleName('Inbox , 3 waiting');
    expect(within(nav).getByRole('link', { name: /Reviews/ })).toHaveAccessibleName('Reviews , 1 waiting');
    expect(state.calls).toContain('GET /api/v1/inbox/counts');
  });
});
