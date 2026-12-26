import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { IntegrationsPage } from '@/components/integrations/integrations-page';
import { TranscriptPanel } from '@/components/planning/transcript-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/api/v1/integrations') && method === 'GET') {
      return json([
        { id: 'google', name: 'Google Workspace', configured: true, workspaceLevel: false, calendar: true, canConnect: true, setup: 'installation', canSetUp: true, clientId: null,
          redirectUri: 'http://demo.localhost:3000/api/v1/integrations/callback/google', scopes: 'openid email https://www.googleapis.com/auth/calendar', connections: [
          { id: 'i1', provider: 'google', account: 'amara@example.test', scopes: 'calendar', status: 'degraded', failures: 2, lastSyncAt: '2026-03-01T10:00:00Z', lastWebhookAt: null, lastError: 'The service answered 500.', connectedByName: 'Amara Okafor', mine: true, hasWebhookSecret: false },
        ] },
        { id: 'slack', name: 'Slack', configured: true, workspaceLevel: true, calendar: false, canConnect: true, setup: 'workspace', canSetUp: true, clientId: 'slack-client', redirectUri: 'http://demo.localhost:3000/api/v1/integrations/callback/slack', scopes: 'chat:write,commands', connections: [] },
        { id: 'microsoft', name: 'Microsoft 365', configured: false, workspaceLevel: false, calendar: true, canConnect: false, setup: 'none', canSetUp: true, clientId: null, redirectUri: 'http://demo.localhost:3000/api/v1/integrations/callback/microsoft', scopes: 'offline_access User.Read Calendars.ReadWrite', connections: [] },
      ]);
    }
    if (url.endsWith('/integrations/i1/sync')) return json({ connection: {}, summary: 'ok' });
    if (url.endsWith('/integrations/i1/webhook')) return json({ url: 'http://demo.localhost:3000/api/v1/webhooks/integrations/i1', secret: 'abc-secret-123' });
    if (url.endsWith('/integrations/slack/connect')) return json({ url: 'http://127.0.0.1:1/authorize' });
    if (url.endsWith('/integrations/microsoft/app') && method === 'PUT') return json([]);
    if (url.endsWith('/integrations/i1') && method === 'DELETE') return json({ atProvider: 'revoked' });
    if (url.endsWith('/integrations/i1/log')) return json([{ id: 'l1', kind: 'sync', ok: false, detail: 'The service answered 500.', at: '2026-03-01T10:00:00Z' }]);
    if (url.endsWith('/transcript') && method === 'GET') {
      return json({ consents: [{ membershipId: 'm-1', name: 'Amara Okafor', status: 'granted' }, { membershipId: 'm-2', name: 'Kofi Mensah', status: 'pending' }], allGranted: false, isAttendee: true, canRecord: true, hasTranscript: false, text: null, summary: null });
    }
    if (url.endsWith('/transcript/consent')) return json({ consents: [], allGranted: false, isAttendee: true, canRecord: true, hasTranscript: false, text: null, summary: null });
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));

describe('integrations, transcripts and reports', () => {
  it('shows each service as a card, and its settings dialog lets you sync, set up a webhook, see history and disconnect', async () => {
    const { container } = render(<IntegrationsPage />);
    expect(await screen.findByRole('button', { name: 'Google Workspace settings' })).toBeInTheDocument();
    expect(screen.getByText('Trouble syncing')).toBeInTheDocument();
    expect(screen.getByText('Ready to connect')).toBeInTheDocument();
    expect(screen.getByText('Needs setup')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Connected (1)' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Google Workspace settings' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/The service answered 500\. \(2 failures in a row\)/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/integrations/i1/sync'))).toBe(true));

    await userEvent.click(within(dialog).getByRole('tab', { name: 'Webhook' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set up webhook' }));
    expect(await within(dialog).findByDisplayValue('abc-secret-123')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('http://demo.localhost:3000/api/v1/webhooks/integrations/i1')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('tab', { name: 'History' }));
    expect(await within(dialog).findByRole('list', { name: 'History' })).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);

    await userEvent.click(within(dialog).getByRole('tab', { name: 'Connection' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Disconnect' })[0]!);
    await waitFor(() => expect(state.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/integrations/i1'))).toBe(true));
  });

  it('opens setup for a service with no app, shows the redirect address and scopes, and saves the client id and secret', async () => {
    render(<IntegrationsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Microsoft 365 settings' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('tab', { name: 'Setup', selected: true })).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('http://demo.localhost:3000/api/v1/integrations/callback/microsoft')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('offline_access User.Read Calendars.ReadWrite')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Microsoft Entra admin centre/ })).toHaveAttribute('href', expect.stringContaining('entra.microsoft.com'));
    const save = within(dialog).getByRole('button', { name: 'Save app' });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Client ID'), 'ms-client');
    await userEvent.type(within(dialog).getByLabelText('Client secret'), 'ms-secret');
    await userEvent.click(save);
    await waitFor(() => expect(state.calls.find((c) => c.method === 'PUT' && c.url.endsWith('/integrations/microsoft/app'))?.body).toEqual({ clientId: 'ms-client', clientSecret: 'ms-secret' }));
  });

  it('asks the API for the sign-in address when you connect', async () => {
    render(<IntegrationsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Slack settings' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Connect Slack' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/integrations/slack/connect'))).toBe(true));
  });

  it('shows consent per attendee and lets you answer', async () => {
    const { container } = render(<TranscriptPanel meetingId="mt1" meId="m-1" />);
    expect(await screen.findByText(/Kofi Mensah:/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Paste the transcript')).toBeNull(); // not everyone has agreed
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw my consent' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/transcript/consent') && JSON.stringify(c.body).includes('false'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

});
