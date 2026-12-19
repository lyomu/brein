import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AuditPage } from '@/components/admin/audit-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ urls: [] as string[], denied: false }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    if (url.includes('/api/v1/audit')) {
      state.urls.push(url);
      if (state.denied) return json({ code: 'forbidden', detail: 'No' }, 403);
      return json([{ id: 'a1', occurredAt: '2031-03-03T10:00:00Z', actorType: 'user', actorName: 'Amara Okafor', action: 'expense.approved', targetType: 'expense', targetId: 'e1', details: '{"amountCents":4000}' }]);
    }
    return json({});
  }) as typeof fetch;
});

describe('Audit log', () => {
  it('lists entries, filters by action, with no accessibility problems', async () => {
    state.denied = false;
    const { container } = render(<AuditPage />);
    expect(await screen.findByText('expense approved')).toBeInTheDocument();
    expect(screen.getByText(/amountCents: 4000/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText('Action starts with'), 'expense.');
    await waitFor(() => expect(state.urls.some((u) => u.includes('action=expense.'))).toBe(true));
  });

  it('says plainly when the person may not read it', async () => {
    state.denied = true;
    render(<AuditPage />);
    expect(await screen.findByText(/Only owners and admins can read the audit log/)).toBeInTheDocument();
  });
});
