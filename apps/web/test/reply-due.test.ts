import { replyDue } from '@/lib/mail';

describe('Mail › client reply clock', () => {
  const now = Date.parse('2027-01-04T09:00:00Z');

  it('says nothing when no clock runs', () => {
    expect(replyDue(null, now)).toBeNull();
    expect(replyDue(undefined, now)).toBeNull();
  });

  it('counts down, then says the reply is overdue', () => {
    expect(replyDue('2027-01-04T09:30:00Z', now)).toEqual({ label: 'Reply due in 30 min', overdue: false });
    expect(replyDue('2027-01-04T13:00:00Z', now)).toEqual({ label: 'Reply due in 4 h', overdue: false });
    expect(replyDue('2027-01-08T09:00:00Z', now)).toEqual({ label: 'Reply due in 4 days', overdue: false });
    expect(replyDue('2027-01-04T08:59:00Z', now)).toEqual({ label: 'Reply overdue', overdue: true });
  });
});
