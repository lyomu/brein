import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TaskTrashPage } from '@/components/work/task-trash-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as string[], items: [] as unknown[] }));
vi.mock('@/lib/realtime', () => ({ useRealtimeEvent: () => undefined }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/work/trash',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push(`${method} ${url}`);
    if (method === 'POST' && url.includes('/restore')) {
      state.items = [];
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/work/trash')) return json(state.items);
    return json({});
  }) as typeof fetch;
});

const deleted = {
  id: 't1', key: 'LCH-4', title: 'Draft the launch email', projectId: 'p1', projectName: 'Launch',
  deletedAt: '2026-12-20T10:00:00Z', deletedByName: 'Amara Osei', subtasks: 2, removedOn: '2027-01-19T10:00:00Z', canRestore: true,
};

describe('Work › Trash', () => {
  beforeEach(() => {
    state.calls = [];
    state.items = [deleted, { ...deleted, id: 't2', key: 'LCH-9', title: 'Read-only task', subtasks: 0, canRestore: false }];
  });

  it('shows who deleted each task, when, and when it goes for good, with no accessibility problems', async () => {
    const { container } = render(<TaskTrashPage />);
    expect(await screen.findByText('Draft the launch email')).toBeInTheDocument();
    expect(screen.getAllByText(/by Amara Osei/)).toHaveLength(2);
    expect(screen.getAllByText(/Removed for good/)).toHaveLength(2);
    expect(screen.getByText(/2 sub-tasks/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('offers Restore only where the person may restore, and restoring empties the list', async () => {
    render(<TaskTrashPage />);
    await screen.findByText('Draft the launch email');
    expect(screen.queryByRole('button', { name: 'Restore LCH-9' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore LCH-4' }));
    await waitFor(() => expect(state.calls.some((c) => c.startsWith('POST') && c.includes('/work/trash/t1/restore'))).toBe(true));
    expect(await screen.findByText('The trash is empty')).toBeInTheDocument();
  });
});
