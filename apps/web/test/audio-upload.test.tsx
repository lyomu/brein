import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TranscriptPanel } from '@/components/planning/transcript-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string }[], uploaded: false }));
vi.hoisted(() => {
  const open = { consents: [{ membershipId: 'm-1', name: 'Amara Okafor', status: 'granted' }], allGranted: true, isAttendee: true, canRecord: true, hasTranscript: false, text: null, summary: null };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url });
    if (url.includes('/transcript/audio')) state.uploaded = true;
    return json(state.uploaded ? { ...open, hasTranscript: true, text: 'Amara: we ship on Friday.' } : open);
  }) as typeof fetch;
});

describe('Meeting audio upload', () => {
  it('sends a recording and shows the text that comes back', async () => {
    const { container } = render(<TranscriptPanel meetingId="mt1" meId="m-1" />);
    const input = await screen.findByLabelText('Or upload the recording');
    await userEvent.upload(input, new File(['x'], 'sync.wav', { type: 'audio/wav' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.includes('/transcript/audio?name=sync.wav'))).toBe(true));
    expect(await screen.findByText('Amara: we ship on Friday.')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
