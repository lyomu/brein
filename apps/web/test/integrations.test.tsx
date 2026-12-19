import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DashboardsPage } from '@/components/insights/dashboards-page';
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
        { id: 'google', name: 'Google Workspace', configured: true, workspaceLevel: false, calendar: true, canConnect: true, connections: [
          { id: 'i1', provider: 'google', account: 'amara@example.test', scopes: 'calendar', status: 'degraded', failures: 2, lastSyncAt: '2026-03-01T10:00:00Z', lastWebhookAt: null, lastError: 'The service answered 500.', connectedByName: 'Amara Okafor', mine: true, hasWebhookSecret: false },
        ] },
        { id: 'slack', name: 'Slack', configured: true, workspaceLevel: true, calendar: false, canConnect: true, connections: [] },
        { id: 'microsoft', name: 'Microsoft 365', configured: false, workspaceLevel: false, calendar: true, canConnect: false, connections: [] },
      ]);
    }
    if (url.endsWith('/integrations/i1/sync')) return json({ connection: {}, summary: 'ok' });
    if (url.endsWith('/integrations/i1/webhook')) return json({ url: 'http://demo.localhost:3000/api/v1/webhooks/integrations/i1', secret: 'abc-secret-123' });
    if (url.endsWith('/integrations/slack/connect')) return json({ url: 'http://127.0.0.1:1/authorize' });
    if (url.endsWith('/integrations/i1/log')) return json([{ id: 'l1', kind: 'sync', ok: false, detail: 'The service answered 500.', at: '2026-03-01T10:00:00Z' }]);
    if (url.endsWith('/transcript') && method === 'GET') {
      return json({ consents: [{ membershipId: 'm-1', name: 'Amara Okafor', status: 'granted' }, { membershipId: 'm-2', name: 'Kofi Mensah', status: 'pending' }], allGranted: false, isAttendee: true, canRecord: true, hasTranscript: false, text: null, summary: null });
    }
    if (url.endsWith('/transcript/consent')) return json({ consents: [], allGranted: false, isAttendee: true, canRecord: true, hasTranscript: false, text: null, summary: null });
    if (url.endsWith('/insights/overview')) {
      return json({ asOf: '2026-03-01', sections: [
        { key: 'work', title: 'Work', figures: [{ key: 'open', label: 'Open tasks', value: 12, unit: 'tasks' }, { key: 'overdue', label: 'Overdue', value: 3, unit: 'tasks' }] },
        { key: 'finance', title: 'Money', figures: [{ key: 'spent', label: 'Approved or paid expenses this year', value: 125000, unit: 'cents' }] },
      ], series: [{ name: 'Tasks', days: [{ day: '2026-02-28', created: 4, completed: 2 }, { day: '2026-03-01', created: 1, completed: 3 }] }] });
    }
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));

describe('integrations, transcripts and reports', () => {
  it('shows each service, its health and last error, and lets you sync, set up a webhook and see history', async () => {
    const { container } = render(<IntegrationsPage />);
    expect(await screen.findByText('amara@example.test')).toBeInTheDocument();
    expect(screen.getByText('Trouble syncing')).toBeInTheDocument();
    expect(screen.getByText(/The service answered 500\. \(2 failures in a row\)/)).toBeInTheDocument();
    expect(screen.getByText('Not set up')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Connect Microsoft/ })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/integrations/i1/sync'))).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Set up webhook' }));
    expect(await screen.findByText('abc-secret-123')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByRole('list', { name: 'History' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks the API for the sign-in address when you connect', async () => {
    render(<IntegrationsPage />);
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

  it('shows counts and a two-week chart', async () => {
    const { container } = render(<DashboardsPage />);
    expect(await screen.findByText('Open tasks')).toBeInTheDocument();
    expect(screen.getByText('$1,250')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Tasks per day/ })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
