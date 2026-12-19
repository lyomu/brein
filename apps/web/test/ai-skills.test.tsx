import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AiSkillsPage } from '@/components/ai-skills/ai-skills-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/ai/skills') && method === 'GET') {
      return json({
        skills: [{ name: 'research', description: 'Answers a question by searching what you may read.', tools: ['search_company'], maxSteps: 4 }],
        tools: [{ name: 'search_company', description: 'Find what you may read.', kind: 'READ' }],
      });
    }
    if (url.endsWith('/ai/skills/research/run')) {
      return json({ skill: 'research', text: 'The refund limit is 500.', valid: true, problem: null, modelCalls: 2, steps: [{ kind: 'tool', name: 'search_company', ok: true, note: null }, { kind: 'answer', name: 'final', ok: true, note: null }] });
    }
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));

describe('AI skills', () => {
  it('lists skills and tools, runs a skill and shows each step', async () => {
    const { container } = render(<AiSkillsPage />);
    expect(await screen.findByText('Answers a question by searching what you may read.')).toBeInTheDocument();
    expect(screen.getByText('Reads')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What do you want done?'), 'What is the refund limit?');
    await userEvent.click(screen.getByRole('button', { name: 'Run skill' }));
    expect(await screen.findByText('The refund limit is 500.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Steps' })).toHaveTextContent('tool search_company: ok');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/skills/research/run'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST')?.body).toEqual({ input: 'What is the refund limit?' });
    expect(await axeViolations(container)).toEqual([]);
  });
});
