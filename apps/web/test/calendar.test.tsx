import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { RepeatDialog } from '@/components/calendar/calendar-dialogs';
import { CalendarPage } from '@/components/calendar/calendar-page';
import { EventEditor } from '@/components/calendar/event-editor';
import { GuestInvite } from '@/components/calendar/guest-invite';
import { RoomsPage } from '@/components/calendar/rooms-page';
import { addDays, daysOf, describeRepeat, monthGrid, startOfWeek } from '@/lib/calendar';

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
  invite: null as unknown,
  inviteStatus: 200,
  push: vi.fn(),
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) =>
      new Response(status === 204 ? null : JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.includes('/public/events/')) {
      if (state.inviteStatus !== 200) return json({ detail: 'This event is over, so the invitation link no longer works.', code: 'expired' }, state.inviteStatus);
      if (method === 'POST') state.invite = { ...(state.invite as object), response: JSON.parse(String(init!.body)).response };
      return json(state.invite);
    }
    if (url.endsWith('/calendar/calendars')) {
      return json([
        { id: 'c-1', name: 'My calendar', kind: 'personal', canEdit: true },
        { id: 'c-2', name: 'Company', kind: 'organisation', canEdit: false },
      ]);
    }
    if (url.includes('/calendar/events?')) return json(state.events);
    if (/\/calendar\/events\/[^/]+\/response$/.test(url)) return json({ ...(state.detail as object), myResponse: 'accepted' });
    if (/\/calendar\/events\/[^/?]+(\?.*)?$/.test(url) && method === 'GET') return json(state.detail);
    if (/\/calendar\/events\/[^/?]+(\?.*)?$/.test(url) && method === 'PATCH') return json(state.detail);
    if (/\/calendar\/events\/[^/?]+(\?.*)?$/.test(url) && method === 'DELETE') return json(null, 204);
    if (url.endsWith('/calendar/events') && method === 'POST') return json({ ...(state.detail as object), id: 'e-new' }, 201);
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
  // jsdom has no PointerEvent; the time grid needs clientY on pointer events
  if (typeof window !== 'undefined' && !('PointerEvent' in window)) {
    class PointerEventShim extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventShim;
  }
});
vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, permissions: state.permissions }),
  can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p),
  useOptionalSession: () => null,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: state.push, replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/calendar',
}));

const at = (hour: number) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const todayLabel = () => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const occurrence = (over: Record<string, unknown> = {}) => ({
  eventId: 'e-1', calendarId: 'c-1', calendarName: 'My calendar', calendarKind: 'personal', kind: 'event', title: 'Design review', location: '',
  occursAt: at(10), startsAt: at(10), endsAt: at(11), allDay: false, timeZone: 'UTC', recurring: false, changed: false, videoUrl: null,
  organizerId: 'm-2', organizerName: 'Kofi Mensah', roomName: null, myResponse: 'pending', attendeeCount: 2, canEdit: false, ...over,
});
const mount = (initial: { view?: string } = {}, mode: 'all' | 'me' | 'teams' = 'all') =>
  render(<TooltipProvider><CalendarPage mode={mode} initial={initial} /></TooltipProvider>);
const post = () => state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/calendar/events'));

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
    window.localStorage.clear();
    state.calls.length = 0;
    state.push.mockReset();
    state.events = [occurrence()];
    state.tasks = [];
    state.busy = [];
    state.rooms = [{ id: 'r-1', name: 'Room 2', capacity: 8, active: true }];
    state.bookings = [];
    state.permissions = [];
    state.detail = {
      id: 'e-1', calendarId: 'c-1', calendarName: 'My calendar', calendarKind: 'personal', kind: 'event', title: 'Design review',
      description: 'Bring the mock-ups.', location: 'Room 2', startsAt: at(10), endsAt: at(11), allDay: false, timeZone: 'UTC',
      recurrence: { freq: 'none', interval: 1, until: null, count: null, byDay: [], monthMode: 'day' }, videoUrl: 'https://meet.example.com/abc',
      reminders: [10], myRemindersOff: false, organizerId: 'm-2', organizerName: 'Kofi Mensah', roomId: null, roomName: null, myResponse: 'pending', canEdit: false,
      attendees: [{ membershipId: 'm-1', name: 'Amara Okafor', response: 'pending' }, { membershipId: 'm-2', name: 'Kofi Mensah', response: 'accepted' }],
      guests: [{ id: 'g-1', email: 'sam@outside.example.com', name: 'Sam', response: 'accepted', answeredAt: null }],
    };
  });

  it('opens on the week time grid with today, the now line and the event, and passes accessibility checks', async () => {
    const { container } = mount();
    const today = await screen.findByRole('group', { name: todayLabel() });
    expect(await within(today).findByRole('button', { name: /^Design review, / })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeInTheDocument();
    expect(today.querySelector('[data-now-line]')).not.toBeNull(); // the now line
    expect(screen.getByRole('checkbox', { name: 'Company' })).toBeChecked();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows how full each day is, today at a glance, and the free time between events in the agenda', async () => {
    state.events = [
      occurrence({ myResponse: 'accepted' }),
      occurrence({ eventId: 'e-2', title: 'Planning', occursAt: at(14), startsAt: at(14), endsAt: at(15), myResponse: 'accepted' }),
      occurrence({ eventId: 'e-3', title: 'Skipped', occursAt: at(15), startsAt: at(15), endsAt: at(16), myResponse: 'declined' }),
    ];
    const { container } = mount();
    expect(await screen.findByText('2h of 8h')).toBeInTheDocument(); // the declined one doesn't count
    const panel = screen.getByRole('region', { name: 'Today' });
    expect(within(panel).getByText('Up next')).toBeInTheDocument();
    expect(within(panel).getByText('Free time left')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: '0' })).toHaveAttribute('href', '/work/my-tasks');
    expect(screen.getByRole('link', { name: /New event/ })).toHaveAttribute('href', expect.stringContaining('/calendar/events/new'));
    await userEvent.keyboard('a');
    const agenda = await screen.findByRole('list', { name: 'Agenda' });
    expect(within(agenda).getByText('3h free')).toBeInTheDocument(); // 11:00 to 14:00
    expect(within(agenda).getByText('2h free')).toBeInTheDocument(); // 15:00 to 17:00, the declined event leaves it free
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.keyboard('m');
    expect(await screen.findAllByRole('button', { name: /^Week \d+, show the week$/ })).toHaveLength(6);
  });

  it('switches views with the keyboard: day, month and agenda', async () => {
    mount();
    await screen.findByRole('button', { name: /^Design review, / });
    await userEvent.keyboard('d');
    expect(await screen.findByRole('button', { name: 'Previous day' })).toBeInTheDocument();
    await userEvent.keyboard('m');
    expect(await screen.findByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    await userEvent.keyboard('a');
    expect(await screen.findByRole('button', { name: 'Previous period' })).toBeInTheDocument();
    expect(await within(await screen.findByRole('list', { name: 'Agenda' })).findByText('Design review')).toBeInTheDocument();
    await userEvent.keyboard('?');
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('peeks at an event with its guests and call link, and sends your answer', async () => {
    state.events = [occurrence({ videoUrl: 'https://meet.example.com/abc' })];
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /^Design review, / }));
    expect(await screen.findByText('Bring the mock-ups.')).toBeInTheDocument();
    expect(screen.getByText(/sam@outside\.example\.com|Sam/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Join the call/ })).toHaveAttribute('href', 'https://meet.example.com/abc');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull(); // not yours to change
    await userEvent.click(within(screen.getByRole('group', { name: 'Your answer' })).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/events/e-1/response'))).toBe(true));
    expect(state.calls.find((c) => c.url.endsWith('/events/e-1/response'))!.body).toEqual({ response: 'accepted' });
  });

  it('creates an event by dragging on empty time and saving the quick form', async () => {
    mount({ view: 'day' });
    const today = await screen.findByRole('group', { name: todayLabel() });
    await within(today).findByRole('button', { name: /^Design review, / });
    fireEvent.pointerDown(today, { button: 0, clientY: 14 * 48, pointerId: 1 });
    fireEvent.pointerMove(today, { clientY: 15 * 48, pointerId: 1 });
    fireEvent.pointerUp(today, { clientY: 15 * 48, pointerId: 1 });
    const title = await screen.findByPlaceholderText('Add a title');
    await userEvent.type(title, 'Planning');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post()).toBeDefined());
    const body = post()!.body!;
    expect(body).toMatchObject({ title: 'Planning', allDay: false });
    expect(new Date(String(body.startsAt)).getTime()).toBe(new Date(at(14)).getTime());
    expect(new Date(String(body.endsAt)).getTime()).toBe(new Date(at(15)).getTime());
  });

  it('asks which dates when a repeating event is dragged to a new time', async () => {
    state.events = [occurrence({ recurring: true, canEdit: true, organizerId: 'm-1', myResponse: 'accepted' })];
    mount({ view: 'day' });
    const block = await screen.findByRole('button', { name: /^Design review, .*repeats$/ });
    fireEvent.pointerDown(block, { button: 0, clientX: 5, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(block, { clientX: 5, clientY: 148, pointerId: 1 });
    fireEvent.pointerUp(block, { clientX: 5, clientY: 148, pointerId: 1 });
    const dialog = await screen.findByRole('dialog', { name: 'Change repeating event' });
    expect(within(dialog).getByRole('radio', { name: 'This event' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'This and following events' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = state.calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url).toContain('/calendar/events/e-1?scope=this&occursAt=');
    expect(new Date(String(patch.body!.startsAt)).getTime()).toBe(new Date(at(11)).getTime());
  });

  it('lists my task due dates on the grid', async () => {
    const day = new Date();
    const due = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    state.tasks = [{ id: 't-1', projectId: 'p-1', key: 'ENG-4', title: 'Ship the thing', dueDate: due, statusKind: 'started' }];
    mount();
    expect(await screen.findByRole('link', { name: /ENG-4 Ship the thing/ })).toHaveAttribute('href', '/work/tasks/ENG-4');
  });
});

describe('custom repeat', () => {
  it('builds every Monday and Wednesday, ending after five times', async () => {
    const onSave = vi.fn();
    render(<RepeatDialog open startKey="2026-03-02" value={{ freq: 'none', interval: 1, until: null }} onClose={() => {}} onSave={onSave} />);
    const dialog = await screen.findByRole('dialog', { name: 'Custom repeat' });
    expect(within(dialog).getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wednesday' }));
    await userEvent.click(within(dialog).getByRole('radio', { name: /After/ }));
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Number of times' }), { target: { value: '5' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ freq: 'weekly', interval: 1, byDay: ['MO', 'WE'], count: 5, until: null }));
  });

  it('describes repeats in words', () => {
    expect(describeRepeat({ freq: 'monthly', interval: 1, until: null, monthMode: 'last' }, '2026-01-30')).toMatch(/last Friday/);
    expect(describeRepeat({ freq: 'none', interval: 1, until: null }, '2026-01-30')).toBe('Does not repeat');
  });
});

describe('event editor', () => {
  beforeEach(() => {
    window.localStorage.clear();
    state.calls.length = 0;
    state.push.mockReset();
    state.busy = [];
    state.rooms = [];
    state.detail = {};
  });
  const editor = () => render(<TooltipProvider><EventEditor params={{ start: at(9), end: at(10) }} /></TooltipProvider>);

  it('creates an event with a colleague and an outside guest', async () => {
    const { container } = editor();
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Planning' } });
    await userEvent.click(await screen.findByLabelText('Kofi Mensah'));
    expect(screen.getByLabelText('Kofi Mensah')).toBeChecked();
    fireEvent.change(screen.getByLabelText(/Guests from outside/), { target: { value: 'sam@outside.example.com' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add guest' }));
    expect(within(screen.getByRole('list', { name: 'Guests from outside' })).getByText('sam@outside.example.com')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(post()).toBeDefined());
    expect(post()!.body).toMatchObject({
      title: 'Planning', allDay: false, attendeeIds: ['m-2'], guests: [{ email: 'sam@outside.example.com' }],
      recurrence: { freq: 'none' },
    });
    await waitFor(() => expect(state.push).toHaveBeenCalledWith(expect.stringMatching(/^\/calendar\?view=week&date=/)));
  }, 20_000);

  it('warns when an invited person is busy and offers free times', async () => {
    state.busy = [{ membershipId: 'm-2', name: 'Kofi Mensah', busy: [{ startsAt: at(9), endsAt: at(10) }] }];
    editor();
    await userEvent.click(await screen.findByLabelText('Kofi Mensah'));
    expect(screen.getByLabelText('Kofi Mensah')).toBeChecked();
    expect(await screen.findByText(/Kofi Mensah is busy at this time/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Find a time everyone is free/ }));
    const list = await screen.findByRole('list', { name: 'Free times' });
    await userEvent.click(within(list).getAllByRole('button')[0]!);
    const ask = state.calls.find((c) => c.url.endsWith('/calendar/suggestions'))!.body!;
    expect(ask).toMatchObject({ membershipIds: ['m-1', 'm-2'], durationMinutes: 60 });
  }, 20_000);
});

describe('guest invitation page', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.inviteStatus = 200;
    state.invite = {
      title: 'Supplier review', startsAt: '2027-06-01T09:00:00Z', endsAt: '2027-06-01T10:00:00Z', allDay: false, timeZone: 'UTC',
      location: 'Head office', videoUrl: null, recurring: false, organizerName: 'Amara Okafor', workspaceName: 'Okafor Studio',
      guestName: 'Sam', response: 'pending',
    };
  });

  it('shows the event and records the answer', async () => {
    const { container } = render(<GuestInvite token="tok-1234567890abcdefghij" />);
    expect(await screen.findByText('Supplier review')).toBeInTheDocument();
    expect(screen.getByText('Head office')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I’m going' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.includes('/public/events/tok-1234567890abcdefghij'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST')!.body).toEqual({ response: 'accepted' });
    expect(await screen.findByRole('button', { name: 'Yes, I’m going' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('explains when the link no longer works', async () => {
    state.inviteStatus = 410;
    render(<GuestInvite token="tok-expired-abcdefghijklmnop" />);
    expect(await screen.findByText('This invitation can’t be opened')).toBeInTheDocument();
    expect(screen.getByText(/no longer works/)).toBeInTheDocument();
  });
});

describe('rooms', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.push.mockReset();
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
