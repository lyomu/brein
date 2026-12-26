import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AiUsagePage } from '@/components/ai-usage/ai-usage-page';
import { MemoryPage } from '@/components/memory/memory-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.includes('/api/v1/memory') && method === 'GET') {
      return json([
        { id: 'm1', kind: 'operational', title: 'Refund limit', body: 'Refunds up to 500.', scope: 'workspace', teamId: null, teamName: null, source: { type: null, id: null, label: null },
          createdById: 'x', createdByName: 'Amara Okafor', createdAt: '2026-03-01T10:00:00Z', updatedAt: '2026-03-01T10:00:00Z', expiresAt: null, canEdit: true,
          revisions: [{ id: 'r1', title: 'Refund limit', body: 'Refunds up to 300.', note: 'Policy changed', changedByName: 'Amara Okafor', changedAt: '2026-03-02T10:00:00Z' }] },
      ]);
    }
    if (url.endsWith('/ai/usage?days=30')) {
      return json({ days: 30, total: { requests: 12, errors: 1, blocked: 2, inputTokens: 100, outputTokens: 50, costMicros: 1440000, unpricedRequests: 3 },
        byFeature: [{ label: 'work.summary', requests: 9, tokens: 120, costMicros: 1000000 }], byModel: [{ label: 'model-a', requests: 12, tokens: 150, costMicros: 1440000 }],
        byPerson: [{ label: 'Amara Okafor', requests: 12, tokens: 150, costMicros: 1440000 }], byAgent: [], byDay: [] });
    }
    if (url.endsWith('/ai/budget') && method === 'GET') return json({ limitMicros: 2000000, alertPercent: 80, hardStop: true, spentMicros: 1440000, percent: 72, blocked: false });
    if (url.endsWith('/ai/budget') && method === 'PUT') return json({ limitMicros: 5000000, alertPercent: 80, hardStop: true, spentMicros: 1440000, percent: 28, blocked: false });
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));

describe('memory and AI usage', () => {
  it('lists memories, shows history on open, and sends a correction with its note', async () => {
    const { container } = render(<MemoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Refund limit' }));
    expect(await screen.findByRole('list', { name: 'History' })).toHaveTextContent('Policy changed');
    await userEvent.clear(screen.getByLabelText('Correct the text'));
    await userEvent.type(screen.getByLabelText('Correct the text'), 'Refunds up to 800.');
    expect(screen.getByRole('button', { name: 'Save correction' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Why it changed'), 'Raised in April');
    await userEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/memory/m1'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ body: 'Refunds up to 800.', note: 'Raised in April' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows usage, and saves a new budget in dollars', async () => {
    const { container } = render(<AiUsagePage />);
    expect(await screen.findByRole('meter', { name: 'Budget used' })).toBeInTheDocument();
    expect(screen.getByText(/of \$2\.00/)).toBeInTheDocument();
    expect(screen.getByText('Work summaries')).toBeInTheDocument();
    expect(screen.getByText('work.summary')).toBeInTheDocument();
    expect(screen.getByText(/3 requests used a model with no price/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Limit in US dollars'));
    await userEvent.type(screen.getByLabelText('Limit in US dollars'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save budget' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/ai/budget'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'PUT')?.body).toEqual({ limitDollars: 5, alertPercent: 80, hardStop: true });
    expect(await axeViolations(container)).toEqual([]);
  });
});
