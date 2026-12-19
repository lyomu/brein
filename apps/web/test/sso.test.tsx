import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SsoPage } from '@/components/admin/sso-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/access/sso') && method === 'GET') return json({ issuer: '', clientId: '', hasSecret: false, allowedDomains: [], provisionNewPeople: false, defaultRole: 'member', enabled: false, enforced: false, redirectUri: 'https://demo.example.com/api/v1/auth/sso/callback', scimBaseUrl: 'https://demo.example.com/api/v1/scim/v2' });
    if (url.endsWith('/scim-tokens') && method === 'GET') return json([]);
    if (url.endsWith('/scim-tokens') && method === 'POST') return json({ id: 't1', label: 'Okta', token: 'scim_secret_value' }, 201);
    return json({});
  }) as typeof fetch;
});

describe('Single sign-on', () => {
  it('saves a provider and shows a new SCIM token once', async () => {
    const { container } = render(<SsoPage />);
    await userEvent.type(await screen.findByLabelText('Provider address (issuer)'), 'https://idp.example.com');
    await userEvent.type(screen.getByLabelText('Client id'), 'cb-client');
    await userEvent.type(screen.getByLabelText(/Client secret/), 'shh');
    await userEvent.click(screen.getByLabelText('Switch single sign-on on'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && JSON.stringify(c.body).includes('"enabled":true') && JSON.stringify(c.body).includes('cb-client'))).toBe(true));
    await userEvent.type(screen.getByLabelText('Token name'), 'Okta');
    await userEvent.click(screen.getByRole('button', { name: 'Make token' }));
    expect(await screen.findByText('scim_secret_value')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
