import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { McpPanel } from '@/components/integrations/mcp-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (method === 'GET') return json([{ id: 's1', name: 'docs', url: 'https://mcp.example.com/mcp', enabled: true, hasToken: true, tools: [{ name: 'lookup', description: 'Look something up' }], allowed: [], lastError: null }]);
    return json({});
  }) as typeof fetch;
});

describe('MCP servers', () => {
  it('switches a discovered tool on, with no accessibility problems', async () => {
    const { container } = render(<McpPanel />);
    await userEvent.click(await screen.findByLabelText('Allow lookup on docs'));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/s1/tools') && JSON.stringify(c.body).includes('lookup'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
