'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Icon,
  Input,
  Label,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addDays, bookingsBetween, createRoom, dayKey, listRooms, updateRoom, type Booking } from '@/lib/calendar';
import { useRealtimeEvent } from '@/lib/realtime';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const slot = (b: Booking) => {
  const s = new Date(b.startsAt);
  const e = new Date(b.endsAt);
  const t = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${s.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${t(s)} to ${t(e)}`;
};

/** Calendar → Rooms: every room with who has it over the next two weeks. Managers add and retire rooms. */
export function RoomsPage() {
  const me = useMe();
  const manage = can(me, 'org.manage');
  const start = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const end = addDays(start, 14);
  const rooms = useData('calendar-rooms', () => listRooms(), []);
  const bookings = useData(`calendar-bookings-${dayKey(start)}`, () => bookingsBetween(start, end), []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  useRealtimeEvent((e) => {
    if (e.type === 'calendar.event_changed') void bookings.reload();
  });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createRoom(name, capacity ? Number(capacity) : undefined);
      setAdding(false);
      setName('');
      setCapacity('');
      void rooms.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function retire(id: string, active: boolean) {
    try {
      await updateRoom(id, { active });
      void rooms.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const list = rooms.data ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Rooms</h1>
        {manage && (
          <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            <Icon name="add" size={16} /> Add room
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {rooms.error && (
          <p role="alert" className="text-sm text-destructive">
            {rooms.error}
          </p>
        )}
        {list.length === 0 && !rooms.error && (
          <EmptyState icon="meeting_room" title="No rooms yet" description={manage ? 'Add a room, then book it from any event.' : 'Ask an admin to add the rooms people can book.'} />
        )}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((r) => {
            const mine = (bookings.data ?? []).filter((b) => b.roomId === r.id);
            return (
              <li key={r.id} aria-label={r.name} className="rounded-md border border-border bg-card p-3">
                <div className="flex items-center gap-2">
                  <Icon name="meeting_room" size={18} className="text-muted-foreground" />
                  <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{r.name}</h2>
                  {!r.active && <span className="text-xs text-muted-foreground">Not bookable</span>}
                </div>
                <p className="text-xs text-muted-foreground">{r.capacity ? `${r.capacity} seats` : 'Capacity not set'}</p>
                <h3 className="mt-2 text-xs font-semibold text-foreground">Next two weeks</h3>
                {mine.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Free.</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {mine.slice(0, 6).map((b) => (
                      <li key={`${b.eventId}-${b.startsAt}`} className="flex justify-between gap-2">
                        <span className="text-foreground">{slot(b)}</span>
                        <span className="truncate text-muted-foreground">{b.bookedBy}</span>
                      </li>
                    ))}
                    {mine.length > 6 && <li className="text-muted-foreground">+{mine.length - 6} more</li>}
                  </ul>
                )}
                {manage && (
                  <Button variant="ghost" size="sm" className="mt-2" onClick={() => void retire(r.id, !r.active)}>
                    {r.active ? 'Stop bookings' : 'Allow bookings'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent size="sm">
          <form onSubmit={add} className="space-y-3">
            <DialogHeader>
              <DialogTitle>Add a room</DialogTitle>
              <DialogDescription>People book it when they create an event.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor="room-name">Name</Label>
              <Input id="room-name" value={name} maxLength={80} required autoFocus onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="room-cap">Seats (optional)</Label>
              <Input id="room-cap" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim()}>
                Add room
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
