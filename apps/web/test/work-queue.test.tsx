import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { WorkQueuePage } from '@/components/work/work-queue';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as string[], items: [] as unknown[], incomplete: false }));
// Outside a session, useMe returns the preview person, which the shell needs.
vi.mock('@/lib/realtime', () => ({ useRealtimeEvent: () => undefined }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), item: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/work/inbox',
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.item ? { item: nav.item } : {}),
}));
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
      return json({ view, items: state.items, counts: { inbox: 3, reviews: 1, drafts: 2 }, incomplete: state.incomplete });
    }
    if (url.includes('/notifications/')) return new Response(null, { status: 204 });
    return json({});
  }) as typeof fetch;
});

const now = new Date().toISOString();
const inboxItems = [
  { category: 'task', kind: 'task', id: 't1', title: 'INB-1 Write the brief', detail: 'Launch · In progress', link: '/work/tasks/INB-1', at: now, due: '2026-12-24' },
  { category: 'approval', kind: 'leave', id: 'l1', title: 'Kofi Mensah asks for annual leave', detail: '2026-12-28 to 2026-12-29 · 2 days', link: '/operations/people?tab=leave', at: now, due: null },
  { category: 'mention', kind: 'mention', id: 'n1', title: 'Tomas Herrera mentioned you in #general', detail: 'Tomas Herrera', link: '/communication/channels?c=c1', at: now, due: null },
];

describe('Work Inbox', () => {
  beforeEach(() => {
    state.calls = [];
    state.items = inboxItems;
    state.incomplete = false;
    nav.item = '';
    nav.replace.mockClear();
  });

  it('lists what needs you, each item linking to its source, with no accessibility problems', async () => {
    const { container } = render(<WorkQueuePage view="inbox" />);
    expect(await screen.findByRole('link', { name: 'Open: INB-1 Write the brief' })).toHaveAttribute('href', '/work/tasks/INB-1');
    expect(screen.getByRole('link', { name: 'Open: Kofi Mensah asks for annual leave' })).toHaveAttribute('href', '/operations/people?tab=leave');
    expect(screen.getByText(/Task · Launch · In progress · due 24 Dec/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens an item beside the list, kept in the address', async () => {
    render(<WorkQueuePage view="inbox" />);
    await userEvent.click(await screen.findByRole('button', { name: /Kofi Mensah asks for annual leave/ }));
    expect(nav.replace).toHaveBeenCalledWith('/work/inbox?item=leave-l1', { scroll: false });
  });

  it('shows the picked item in the pane, and J moves to the next', async () => {
    nav.item = 'leave-l1';
    render(<WorkQueuePage view="inbox" />);
    expect(await screen.findByRole('heading', { name: 'Kofi Mensah asks for annual leave' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open to decide' })).toHaveAttribute('href', '/operations/people?tab=leave');
    await userEvent.keyboard('j');
    expect(nav.replace).toHaveBeenCalledWith('/work/inbox?item=mention-n1', { scroll: false });
  });

  it('marks a mention read', async () => {
    render(<WorkQueuePage view="inbox" />);
    await userEvent.click(await screen.findByRole('button', { name: /Mark read: Tomas Herrera mentioned you/ }));
    await waitFor(() => expect(state.calls).toContain('POST /api/v1/notifications/n1/read'));
  });

  it('says when part of the list could not be loaded, and still shows the rest', async () => {
    state.incomplete = true;
    render(<WorkQueuePage view="inbox" />);
    expect(await screen.findByRole('status')).toHaveTextContent('this list may be incomplete');
    expect(screen.getByRole('button', { name: /INB-1 Write the brief/ })).toBeInTheDocument();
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
    expect(await screen.findByRole('link', { name: 'Open: Review a suggested edit to “Handbook”' })).toHaveAttribute('href', '/knowledge/wiki/w1');
    expect(screen.getByRole('heading', { name: 'Reviews' })).toBeInTheDocument();
    expect(state.calls).toContain('GET /api/v1/inbox?view=reviews');
    expect(screen.queryByRole('button', { name: /Mark read/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Drafts', () => {
  const drafts = [
    { category: 'draft', kind: 'studio_draft', id: 'r1', title: 'Expense Claims Procedure', detail: 'Studio · sop', link: '/ai/studio?draft=r1', at: now, due: null },
    { category: 'draft', kind: 'mail_draft', id: 'x1', title: 'Quote for Zainab', detail: 'Mail draft in amara@demo.example.com', link: '/mail?mailbox=b1&folder=drafts', at: now, due: null },
    { category: 'draft', kind: 'wiki_draft', id: 'w1', title: 'Zebrafish plan', detail: 'Wiki page, not published', link: '/knowledge/wiki/w1', at: now, due: null },
    { category: 'draft', kind: 'agent_proposal', id: 'a1', title: 'Create task “Order oboe reeds”', detail: 'Proposed by Doer · waiting for your approval', link: '/workforce/approvals', at: now, due: null },
  ];

  beforeEach(() => {
    state.calls = [];
    state.items = drafts;
    state.incomplete = false;
    nav.item = '';
  });

  it('lists each kind with a link to resume it, with no accessibility problems', async () => {
    const { container } = render(<WorkQueuePage view="drafts" />);
    expect(await screen.findByRole('link', { name: 'Resume: Expense Claims Procedure' })).toHaveAttribute('href', '/ai/studio?draft=r1');
    expect(screen.getByRole('link', { name: 'Resume: Quote for Zainab' })).toHaveAttribute('href', '/mail?mailbox=b1&folder=drafts');
    expect(screen.getByRole('link', { name: /Resume: Create task/ })).toHaveAttribute('href', '/workforce/approvals');
    expect(screen.getByText(/Studio draft · Studio · sop/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('discards a studio draft and rejects an AI proposal, but leaves mail drafts to Mail', async () => {
    render(<WorkQueuePage view="drafts" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Discard: Expense Claims Procedure' }));
    await waitFor(() => expect(state.calls).toContain('DELETE /api/v1/studio/drafts/r1'));
    await userEvent.click(screen.getByRole('button', { name: /Discard: Create task/ }));
    await waitFor(() => expect(state.calls).toContain('POST /api/v1/agents/approvals/a1/decision'));
    expect(screen.queryByRole('button', { name: 'Discard: Quote for Zainab' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Discard: Zebrafish plan' }));
    await waitFor(() => expect(state.calls.some((c) => c.startsWith('DELETE ') && c.endsWith('/api/v1/wiki/pages/w1'))).toBe(true));
    expect(screen.getByRole('link', { name: 'Resume: Zebrafish plan' })).toHaveAttribute('href', '/knowledge/wiki/w1');
  });

  it('says so when there are no drafts', async () => {
    state.items = [];
    render(<WorkQueuePage view="drafts" />);
    expect(await screen.findByText('You have no drafts.')).toBeInTheDocument();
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
    expect(within(nav).getByRole('link', { name: /Drafts/ })).toHaveAccessibleName('Drafts , 2 waiting');
    expect(state.calls).toContain('GET /api/v1/inbox/counts');
  });
});
