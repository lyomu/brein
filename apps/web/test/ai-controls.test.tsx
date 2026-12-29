import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AiFeaturesPage } from '@/components/admin/ai-features-page';
import { MyAiUsageCard } from '@/components/ai-usage/ai-limits';
import { sampleMyAi, showsArea } from '@/lib/ai-controls';

// AI abilities by role (AC-1), switches for single features (AC-3) and personal limits (AC-2). The server checks every
// call; these screens only follow what it says.

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));

vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    state.calls.push({ method, url, body });
    const features = [
      { key: 'assistant', name: 'Assistant', reads: 'Wiki pages.', whenOff: 'The assistant is hidden.', switchedOn: true, serverOff: false, on: true },
      { key: 'mail', name: 'Email summaries and drafts', reads: 'One conversation.', whenOff: 'The buttons disappear.', switchedOn: true, serverOff: true, on: false },
    ];
    if (url.endsWith('/ai/features')) {
      const guests = (body as { guestsMayUseAi?: boolean } | null)?.guestsMayUseAi;
      return json({ guestsMayUseAi: guests ?? true, features, canEdit: true });
    }
    if (url.endsWith('/ai/limits/me')) {
      return json({
        allowance: { limitMicros: 5_000_000, source: 'default', usedMicros: 4_200_000, leftMicros: 800_000, requests: 12 },
        byFeature: [{ feature: 'Assistant', requests: 12, costMicros: 4_200_000 }], managerCanSee: true, resetsOn: '1 January',
      });
    }
    return json({});
  }) as typeof fetch;
});

describe('AI controls', () => {
  it('hides Company AI without any AI use and AI Workforce without agents', () => {
    expect(showsArea(sampleMyAi, 'ai')).toBe(true);
    const none = { ...sampleMyAi, useAi: false, studio: false, runAgents: false, createAgents: false, manage: false };
    expect(showsArea(none, 'ai')).toBe(false);
    expect(showsArea(none, 'workforce')).toBe(false);
    expect(showsArea(none, 'work')).toBe(true);
  });

  it('shows each feature with what it reads, and a feature waiting on the data terms can’t be switched on', async () => {
    render(<AiFeaturesPage />);
    expect(await screen.findByText('Email summaries and drafts')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Email summaries and drafts' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Assistant' })).toBeEnabled();
    expect(screen.getByText('Off until the data terms are agreed')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('switch', { name: 'Guests may use AI' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && (c.body as { guestsMayUseAi?: boolean })?.guestsMayUseAi === false)).toBe(true));
  });

  it('tells people their manager can see their AI figures, never their questions', async () => {
    render(<MyAiUsageCard />);
    expect(await screen.findByText(/\$4\.20/)).toBeInTheDocument();
    expect(screen.getByText(/manager, team lead or department head can see these figures/)).toBeInTheDocument();
    expect(screen.getByText(/never your questions/)).toBeInTheDocument();
  });
});
