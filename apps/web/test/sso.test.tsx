import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SsoPage } from '@/components/admin/sso-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/admin/sso' }));

const blank = {
  protocol: 'oidc', preset: 'generic', issuer: '', clientId: '', hasSecret: false, allowedDomains: [], provisionNewPeople: false, defaultRole: 'member',
  enabled: false, enforced: false, testedAt: null, groupRoles: [], domains: [], samlCertificates: [], samlSsoUrl: '', metadataUrl: null,
  redirectUri: 'https://demo.example.com/api/v1/auth/sso/callback', scimBaseUrl: 'https://demo.example.com/api/v1/scim/v2',
  spEntityId: 'https://demo.example.com/api/v1/auth/sso/saml/metadata', acsUrl: 'https://demo.example.com/api/v1/auth/sso/saml/acs',
  spMetadataUrl: 'https://demo.example.com/api/v1/auth/sso/saml/metadata',
};

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], config: {} as Record<string, unknown> }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    state.calls.push({ method, url, body });
    if (url.endsWith('/access/sso') && method === 'GET') return json(state.config);
    if (url.endsWith('/access/sso') && method === 'PUT') {
      state.config = { ...state.config, ...body, hasSecret: true };
      return json(state.config);
    }
    if (url.endsWith('/sso/domains') && method === 'GET') return json([]);
    if (url.endsWith('/scim-tokens') && method === 'GET') return json([]);
    if (url.endsWith('/scim-tokens') && method === 'POST') return json({ id: 't1', label: 'Okta', token: 'scim_secret_value' }, 201);
    return json({});
  }) as typeof fetch;
});

describe('Single sign-on', () => {
  beforeEach(() => {
    state.calls = [];
    state.config = blank;
  });

  it('connects a provider from its card, keeps it off until a test passes, and shows a new SCIM token once', async () => {
    const { container } = render(<SsoPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Keycloak/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect Keycloak' });
    await userEvent.type(within(dialog).getByLabelText('Issuer address'), 'https://idp.example.com/realms/demo');
    await userEvent.type(within(dialog).getByLabelText('Client id'), 'cb-client');
    await userEvent.type(within(dialog).getByLabelText('Client secret'), 'shh');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      const put = state.calls.find((c) => c.method === 'PUT' && c.url.endsWith('/access/sso'));
      expect(put?.body).toMatchObject({ protocol: 'oidc', preset: 'keycloak', clientId: 'cb-client' });
    });
    // Not tested yet, so it can't be switched on.
    expect(await screen.findByLabelText('Switch single sign-on on')).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Token name'), 'Okta');
    await userEvent.click(screen.getByRole('button', { name: 'Make token' }));
    expect(await screen.findByDisplayValue('scim_secret_value')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
