import type { CalendarEvent } from '@/lib/calendar';
import { busySpans, dayLoad, durationLabel, freeGaps, isoWeek } from '@/lib/calendar-load';

const ev = (from: string, to: string, over: Partial<CalendarEvent> = {}) =>
  ({ eventId: from, calendarId: 'c', calendarName: 'c', calendarKind: 'personal', kind: 'event', title: 't', location: '', startsAt: `2026-03-10T${from}:00Z`, endsAt: `2026-03-10T${to}:00Z`, allDay: false, myResponse: 'accepted', ...over }) as CalendarEvent;
const DAY = '2026-03-10';

describe('day load and free time', () => {
  it('merges overlapping events', () => {
    expect(busySpans([ev('10:00', '11:00'), ev('10:30', '12:00'), ev('14:00', '15:00')], DAY, 'UTC')).toEqual([{ from: 600, to: 720 }, { from: 840, to: 900 }]);
  });

  it('leaves out declined, away, focus and all-day events', () => {
    const list = [
      ev('10:00', '11:00', { myResponse: 'declined' }),
      ev('11:00', '12:00', { kind: 'out_of_office' }),
      ev('12:00', '13:00', { kind: 'focus' }),
      { ...ev('00:00', '00:00'), allDay: true, endsAt: '2026-03-11T00:00:00Z' },
    ];
    expect(busySpans(list, DAY, 'UTC')).toEqual([]);
  });

  it('counts only working hours against the working day', () => {
    expect(dayLoad([ev('08:00', '10:00'), ev('16:00', '18:00')], DAY, 'UTC', 9, 17)).toEqual({ booked: 120, capacity: 480 });
    expect(dayLoad([], DAY, 'UTC', 9, 17)).toEqual({ booked: 0, capacity: 480 });
  });

  it('finds free stretches of at least the minimum, and only what is left of the day', () => {
    const list = [ev('10:00', '11:00'), ev('11:15', '13:00')];
    expect(freeGaps(list, DAY, 'UTC', 9, 17, 30)).toEqual([{ from: 540, to: 600 }, { from: 780, to: 1020 }]);
    expect(freeGaps(list, DAY, 'UTC', 9, 17, 30, 14 * 60)).toEqual([{ from: 840, to: 1020 }]);
    expect(freeGaps([], DAY, 'UTC', 9, 17)).toEqual([{ from: 540, to: 1020 }]);
  });

  it('reads durations and week numbers', () => {
    expect([durationLabel(45), durationLabel(120), durationLabel(90)]).toEqual(['45m', '2h', '1h 30m']);
    expect([isoWeek('2026-01-01'), isoWeek('2026-01-05'), isoWeek('2026-12-28'), isoWeek('2027-01-01'), isoWeek('2021-01-03')]).toEqual([1, 2, 53, 53, 53]);
  });
});
