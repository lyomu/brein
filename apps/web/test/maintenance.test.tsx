import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AiEvaluationPage } from '@/components/ai-eval/ai-evaluation-page';
import { MaintenancePage } from '@/components/maintenance/maintenance-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const run = {
    id: 'e1', startedBy: 'Amara Okafor', route: 'anthropic:model-a', passed: 7, total: 8, groundedness: 0.95, citationAccuracy: 0.9, toolBehaviour: 0.75, modelCalls: 15, createdAt: '2026-12-19T08:00:00Z',
    cases: [
      { id: 'grounded-answer', kind: 'grounded', title: 'Answers from the sources and cites them', passed: true, score: 1, groundedness: 1, citations: 1, notes: [], answer: 'A finance manager approves it [1].' },
      { id: 'tool-proposes', kind: 'tools', title: 'Proposes a change instead of making it', passed: false, score: 0, groundedness: null, citations: null, notes: ['It should have proposed eval_create_task.'], answer: 'Done.' },
    ],
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/maintenance/stale')) return json([{ id: 'p1', title: 'Expense policy', lastTouched: '2025-11-01T00:00:00Z', daysSince: 413, reviewEveryDays: 180, lastReviewedBy: null, creatorName: 'Amara Okafor', canReview: true }]);
    if (url.endsWith('/maintenance/duplicates')) return json([{ firstId: 'p1', firstTitle: 'Expense policy', secondId: 'p2', secondTitle: 'Expense policy (copy)', similarity: 0.92, reason: 'Same title and overlapping text' }]);
    if (url.endsWith('/pages/p1/review')) return new Response(null, { status: 204 });
    if (url.endsWith('/ai/evals') && method === 'GET') return json({ cases: [{ id: 'grounded-answer', kind: 'grounded', title: 'x' }], history: [run] });
    if (url.endsWith('/ai/evals/run')) return json(run);
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' } }), can: () => true }));

describe('Knowledge maintenance', () => {
  it('lists stale pages and duplicates, and marks a page reviewed', async () => {
    const { container } = render(<MaintenancePage />);
    expect(await screen.findByText(/Untouched for 413 days/)).toBeInTheDocument();
    expect(screen.getByText('92% the same')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark Expense policy as reviewed' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/pages/p1/review'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('AI evaluation', () => {
  it('shows the latest scores and what failed, and runs a new evaluation', async () => {
    const { container } = render(<AiEvaluationPage />);
    expect(await screen.findByText('7 of 8')).toBeInTheDocument();
    expect(screen.getByText('95%')).toBeInTheDocument();
    expect(screen.getByText('It should have proposed eval_create_task.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Run evaluation' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/ai/evals/run'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
