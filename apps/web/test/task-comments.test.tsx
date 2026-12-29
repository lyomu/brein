import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TaskActivity } from '@/components/work/task-activity';
import type { TaskComment, WorkTask } from '@/lib/work';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: string }[] }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/work/tasks/LCH-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    if (url.includes('/auth/csrf')) return new Response(JSON.stringify({ token: 't' }), { headers: { 'content-type': 'application/json' } });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : '' });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
});

const task = { id: 't1', key: 'LCH-1', access: 'editor' } as unknown as WorkTask;
const at = new Date().toISOString();
const comments: TaskComment[] = [
  { id: 'c1', authorId: 'author', authorName: 'Amara Osei', body: 'Please check the copy', createdAt: at, assigneeId: 'me', assigneeName: 'Kofi Mensah', assigneeCanOpen: true },
  { id: 'c2', authorId: 'author', authorName: 'Amara Osei', body: 'Old note', createdAt: at },
  { id: 'c3', authorId: 'author', authorName: 'Amara Osei', body: 'For Lena', createdAt: at, assigneeId: 'lena', assigneeName: 'Lena Park', assigneeCanOpen: false },
];

function show() {
  return render(
    <TaskActivity task={task} meId="me" comments={comments} events={[]} people={[{ id: 'me', name: 'Kofi Mensah' }, { id: 'lena', name: 'Lena Park' }]}
      names={{}} onChanged={async () => undefined} upload={async () => []} />,
  );
}

describe('Assigned task comments', () => {
  beforeEach(() => {
    state.calls = [];
  });

  it('marks who each comment is for, flags someone who lost access, and filters the open ones', async () => {
    const { container } = show();
    expect(screen.getByText('For you')).toBeInTheDocument();
    expect(screen.getByText(/Lena Park can’t open this project any more/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open 2' }));
    expect(screen.queryByText('Old note')).not.toBeInTheDocument();
    expect(screen.getByText('Please check the copy')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets the person it is for resolve it', async () => {
    show();
    const [resolve] = screen.getAllByRole('button', { name: 'Resolve' });
    await userEvent.click(resolve!);
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.includes('/comments/c1/resolved') && c.body.includes('true'))).toBe(true));
  });

  it('offers a person to give a new comment to', () => {
    show();
    expect(screen.getByRole('combobox', { name: 'Give this comment to (optional)' })).toHaveDisplayValue('For nobody');
  });
});
