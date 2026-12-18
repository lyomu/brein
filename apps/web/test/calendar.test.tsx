import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { CalendarPage } from '@/components/calendar/calendar-page';
import { RoomsPage } from '@/components/calendar/rooms-page';
import { addDays, daysOf, monthGrid, startOfWeek } from '@/lib/calendar';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
  events: [] as unknown[],
  detail: {} as unknown,
  tasks: [] as unknown[],
  busy: [] as unknown[],
  rooms: [] as unknown[],
  bookings: [] as unknown[],
  permissions: [] as string[],
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/calendar/calendars')) {
      return json([
        { id: 'c-1', name: 'My calendar', kind: 'personal', canEdit: true },
        { id: 'c-2', name: 'Company', kind: 'organisation', canEdit: false },
      ]);
    }
    if (url.includes('/calendar/events?')) return json(state.events);
    if (/\/calendar\/events\/[^/]+\/response$/.test(url)) return json({ ...(state.detail as object), myResponse: 'accepted' });
    if (/\/calendar\/events\/[^/]+$/.test(url) && method === 'GET') return json(state.detail);
    if (url.endsWith('/calendar/events') && method === 'POST') return json({ id: 'e-new' }, 201);
    if (url.endsWith('/calendar/rooms') && method === 'GET') return json(state.rooms);
    if (url.endsWith('/calendar/rooms') && method === 'POST') return json({ id: 'r-new', name: 'Board room', capacity: null, active: true }, 201);
    if (url.includes('/calendar/rooms/') && method === 'PATCH') return json({});
    if (url.includes('/calendar/bookings?')) return json(state.bookings);
    if (url.endsWith('/calendar/availability')) return json(state.busy);
    if (url.endsWith('/calendar/suggestions')) return json([{ startsAt: '2026-03-10T14:00:00.000Z', endsAt: '2026-03-10T15:00:00.000Z' }]);
    if (url.endsWith('/members')) return json([{ membershipId: 'm-2', name: 'Kofi Mensah', email: 'kofi@demo.example.com', role: 'member', status: 'active' }]);
    if (url.includes('/work/my-tasks')) return json(state.tasks);
    return json({});
  }) as typeof fetch;
});
vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, permissions: state.permissions }),
  can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/calendar/me',
}));

const at = (hour: number) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const occurrence = (over: Record<string, unknown> = {}) => ({
  eventId: 'e-1', calendarId: 'c-1', calendarName: 'My calendar', calendarKind: 'personal', title: 'Design review', location: '',
  startsAt: at(10), endsAt: at(11), allDay: false, recurring: false, organizerId: 'm-2', organizerName: 'Kofi Mensah',
  myResponse: 'pending', attendeeCount: 2, canEdit: false, ...over,
});
const mount = () => render(<TooltipProvider><CalendarPage /></TooltipProvider>);

describe('calendar dates', () => {
  it('shows six Monday-first weeks for a month', () => {
    const grid = monthGrid(new Date(2026, 2, 15)); // March 2026
    expect(grid).toHaveLength(42);
    expect(grid[0]!.getDay()).toBe(1);
    expect(startOfWeek(new Date(2026, 2, 15)).getDate()).toBe(9); // Sunday 15th belongs to the week of Monday 9th
    expect(addDays(grid[0]!, 41).getTime()).toBe(grid[41]!.getTime());
  });

  it('spreads an all-day event over its UTC days and a timed one over the days it touches', () => {
    expect(daysOf({ allDay: true, startsAt: '2026-03-10T00:00:00Z', endsAt: '2026-03-12T00:00:00Z' })).toEqual(['2026-03-10', '2026-03-11']);
    const timed = daysOf({ allDay: false, startsAt: new Date(2026, 2, 10, 22).toISOString(), endsAt: new Date(2026, 2, 11, 2).toISOString() });
    expect(timed).toEqual(['2026-03-10', '2026-03-11']);
  });
});

describe('calendar page', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.events = [occurrence()];
    state.tasks = [];
    state.busy = [];
    state.rooms = [{ id: 'r-1', name: 'Room 2', capacity: 8, active: true }];
    state.bookings = [];
    state.permissions = [];
    state.detail = {
      id: 'e-1', calendarId: 'c-1', calendarName: 'My calendar', calendarKind: 'personal', title: 'Design review', description: 'Bring the mock-ups.',
      location: 'Room 2', startsAt: at(10), endsAt: at(11), allDay: false, recurrence: { freq: 'none', interval: 1, until: null },
      organizerId: 'm-2', organizerName: 'Kofi Mensah', myResponse: 'pending', canEdit: false,
      attendees: [{ membershipId: 'm-1', name: 'Amara Okafor', response: 'pending' }, { membershipId: 'm-2', name: 'Kofi Mensah', response: 'accepted' }],
    };
  });

  it('shows the month with an event and passes accessibility checks', async () => {
    const { container } = mount();
    expect(await screen.findByRole('button', { name: /Design review/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Company' })).toBeChecked();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens an event, shows the guests and sends your answer', async () => {
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /Design review/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Bring the mock-ups.')).toBeInTheDocument();
    expect(within(dialog).getByText('Room 2')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull(); // not yours to change
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/events/e-1/response'))).toBe(true));
    expect(state.calls.find((c) => c.url.endsWith('/events/e-1/response'))!.body).toEqual({ response: 'accepted' });
  });

  it('creates an event and invites someone', async () => {
    mount();
    await screen.findByRole('button', { name: /Design review/ });
    await userEvent.click(screen.getByRole('button', { name: /New event/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Planning');
    await userEvent.click(await within(dialog).findByLabelText('Kofi Mensah'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/calendar/events'))).toBe(true));
    const body = state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/calendar/events'))!.body!;
    expect(body).toMatchObject({ title: 'Planning', allDay: false, attendeeIds: ['m-2'], recurrence: { freq: 'none', interval: 1, until: null } });
  });

  it('warns when an invited person is busy and offers free times', async () => {
    state.busy = [{ membershipId: 'm-2', name: 'Kofi Mensah', busy: [{ startsAt: at(9), endsAt: at(10) }] }];
    mount();
    await screen.findByRole('button', { name: /Design review/ });
    await userEvent.click(screen.getByRole('button', { name: /New event/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByLabelText('Kofi Mensah'));
    expect(await within(dialog).findByText(/Kofi Mensah is busy at this time/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Find a time everyone is free/ }));
    const list = await within(dialog).findByRole('list', { name: 'Free times' });
    await userEvent.click(within(list).getAllByRole('button')[0]!);
    expect(within(dialog).queryByRole('list', { name: 'Free times' })).toBeNull();
    const ask = state.calls.find((c) => c.url.endsWith('/calendar/suggestions'))!.body!;
    expect(ask).toMatchObject({ membershipIds: ['m-1', 'm-2'], durationMinutes: 60, dayStartHour: 9, dayEndHour: 17 });
  });

  it('lists my task due dates on the grid', async () => {
    const day = new Date();
    const due = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    state.tasks = [{ id: 't-1', projectId: 'p-1', key: 'ENG-4', title: 'Ship the thing', dueDate: due, statusKind: 'started' }];
    mount();
    expect(await screen.findByRole('link', { name: /ENG-4 Ship the thing/ })).toHaveAttribute('href', '/work/projects/p-1?task=t-1');
  });
});

describe('rooms', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.rooms = [{ id: 'r-1', name: 'Room 2', capacity: 8, active: true }, { id: 'r-2', name: 'Board room', capacity: null, active: true }];
    state.bookings = [{ roomId: 'r-1', eventId: 'e-9', startsAt: at(10), endsAt: at(11), bookedBy: 'Kofi Mensah' }];
    state.permissions = [];
  });

  it('shows each room with who has it, and no management buttons for a member', async () => {
    const { container } = render(<TooltipProvider><RoomsPage /></TooltipProvider>);
    const card = await screen.findByRole('listitem', { name: 'Room 2' });
    expect(within(card).getByText('8 seats')).toBeInTheDocument();
    expect(await within(card).findByText('Kofi Mensah')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Board room' })).getByText('Free.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add room/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets a manager add a room', async () => {
    state.permissions = ['org.manage'];
    render(<TooltipProvider><RoomsPage /></TooltipProvider>);
    await userEvent.click(await screen.findByRole('button', { name: /Add room/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Board room');
    await userEvent.type(within(dialog).getByLabelText(/Seats/), '12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add room' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/calendar/rooms'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/calendar/rooms'))!.body).toEqual({ name: 'Board room', capacity: 12 });
  });
});
