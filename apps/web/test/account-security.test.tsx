import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SecuritySettings } from '@/components/account/security-settings';

import { axeViolations } from '../../../packages/design-system/test/axe';

// Two-step settings cover the whole account, so they ask for proof first (ADR 0052): the password to turn it on, a
// current code to make new recovery codes.

const state = vi.hoisted(() => ({
  mfaEnabled: false,
  calls: [] as { method: string; url: string; body: unknown }[],
}));

vi.mock('@/lib/session', () => ({
  useSession: () => ({ refresh: vi.fn() }),
  useMe: () => ({ user: { mfaEnabled: state.mfaEnabled, recoveryCodesRemaining: 4 }, mfaNotice: null }),
}));

vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    let body: unknown = null;
    if (typeof init?.body === 'string') body = JSON.parse(init.body);
    else if (input instanceof Request && method !== 'GET') body = await input.clone().json().catch(() => null);
    state.calls.push({ method, url, body });
    if (url.includes('/auth/mfa/setup')) {
      return (body as { password?: string })?.password === 'right password'
        ? json({ secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/Company%20Brain:a@b.example?secret=JBSWY3DPEHPK3PXP' })
        : json({ status: 400, code: 'wrong_password', detail: 'Your password isn’t right.' }, 400);
    }
    if (url.includes('/auth/mfa/recovery-codes')) {
      return json({ recoveryCodes: Array.from({ length: 10 }, (_, i) => `code-${i}`) });
    }
    return json({});
  }) as typeof fetch;
});

beforeEach(() => {
  state.calls.length = 0;
});

describe('two-step settings', () => {
  it('asks for the password before setup, and lets a wrong one be tried again', async () => {
    state.mfaEnabled = false;
    const user = userEvent.setup();
    const { container } = render(<SecuritySettings />);
    await user.click(screen.getByRole('button', { name: 'Set up authenticator app' }));
    const password = screen.getByLabelText('Your password');
    expect(await axeViolations(container)).toEqual([]);

    await user.type(password, 'wrong');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Your password isn’t right.')).toBeInTheDocument();

    await user.clear(password);
    await user.type(password, 'right password');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.queryByLabelText('Your password')).not.toBeInTheDocument());
    const setups = state.calls.filter((c) => c.url.includes('/auth/mfa/setup'));
    expect(setups.map((c) => c.body)).toEqual([{ password: 'wrong' }, { password: 'right password' }]);
  });

  it('asks for a current code before making new recovery codes', async () => {
    state.mfaEnabled = true;
    const user = userEvent.setup();
    render(<SecuritySettings />);
    await user.click(screen.getByRole('button', { name: 'Make new codes' }));
    await user.type(screen.getByRole('textbox'), '123456');
    await user.click(screen.getByRole('button', { name: 'Make new codes' }));
    expect(await screen.findByText('code-0')).toBeInTheDocument();
    expect(state.calls.find((c) => c.url.includes('/auth/mfa/recovery-codes'))?.body).toEqual({ code: '123456' });
  });
});
