import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AppsPage } from '@/components/apps/apps-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const summary = { id: 'a1', name: 'Quote', kind: 'calculator', version: 2, ownerName: 'Amara Okafor', role: 'owner', visibility: 'private', updatedAt: '2026-01-01T00:00:00Z' };
    if (method === 'GET' && url.endsWith('/apps')) return json([summary]);
    if (method === 'GET' && url.endsWith('/apps/a1')) return json({ app: summary, spec: { inputs: [{ key: 'price', label: 'Price', default: 10 }], outputs: [{ key: 'net', label: 'Net', formula: 'price * 2' }] }, shares: [] });
    if (url.endsWith('/a1/versions/1/restore')) return json({ app: { ...summary, version: 3 }, spec: { inputs: [], outputs: [] }, shares: [] });
    if (url.endsWith('/a1/versions')) return json([{ version: 2, savedByName: 'Amara Okafor', savedAt: '2026-01-02T00:00:00Z' }, { version: 1, savedByName: 'Amara Okafor', savedAt: '2026-01-01T00:00:00Z' }]);
    if (url.endsWith('/a1/calculate')) return json({ values: { net: 40 } });
    if (url.endsWith('/generate')) return json({ kind: 'tracker', name: 'Bug list', spec: { columns: [{ key: 'title', label: 'Title', type: 'text' }] } });
    return json({});
  }) as typeof fetch;
});

describe('Apps', () => {
  it('opens a calculator and shows its result, with no accessibility problems', async () => {
    const { container } = render(<AppsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open Quote' }));
    await userEvent.type(await screen.findByLabelText('Price'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText(/Net: 40/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('brings an earlier version back', async () => {
    render(<AppsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Quote' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Earlier versions/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Restore version 1' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/a1/versions/1/restore'))).toBe(true));
  });

  it('shows an AI draft without saving it', async () => {
    render(<AppsPage />);
    await userEvent.type(await screen.findByLabelText('Describe what you need'), 'track bugs');
    await userEvent.click(screen.getByRole('button', { name: 'Draft with AI' }));
    expect(await screen.findByText(/Nothing is saved until you save it/)).toBeInTheDocument();
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/generate'))).toBe(true));
    expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/apps'))).toBe(false);
  });
});
