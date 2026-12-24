import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DataPage } from '@/components/admin/data-page';

import { choose } from './choose';
import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/governance/policy') && method === 'GET') return json({ transcriptDays: 90, chatDays: null, notificationDays: null, aiHistoryDays: null, dataRegion: '', installRegion: '' });
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm-2', name: 'Kofi Mensah', status: 'active' }]);
    return json({});
  }) as typeof fetch;
});

describe('Data and privacy', () => {
  it('saves retention, and erases a chosen member', async () => {
    const { container } = render(<DataPage />);
    const chat = await screen.findByLabelText('Chat messages (days)');
    await userEvent.type(chat, '120');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && JSON.stringify(c.body).includes('"chatDays":120'))).toBe(true));
    await choose(await screen.findByLabelText('Person'), 'Kofi Mensah');
    await userEvent.click(screen.getByRole('button', { name: 'Erase' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/members/m-2/erase'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
