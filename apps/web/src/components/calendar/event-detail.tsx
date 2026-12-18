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
  Icon,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { deleteEvent, getEvent, KIND_LABEL, respondToEvent, RESPONSE_LABEL, skipOccurrence, type CalendarEvent, type EventDetail as Detail } from '@/lib/calendar';
import { MeetingPanel } from '@/components/planning/meeting-panel';
import { useData } from '@/lib/use-data';

const when = (e: Detail, o: CalendarEvent) => {
  if (o.allDay) return new Date(`${o.startsAt.slice(0, 10)}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const s = new Date(o.startsAt);
  const f = new Date(o.endsAt);
  return `${s.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}, ${s.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} to ${f.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};

/** One event: details, who is coming, your answer, and (if you may) edit, skip or delete. */
export function EventView({
  occurrence,
  onClose,
  onEdit,
  onChanged,
}: {
  occurrence: CalendarEvent | null;
  onClose: () => void;
  onEdit: (event: Detail) => void;
  onChanged: () => void;
}) {
  const detail = useData(occurrence ? `event-${occurrence.eventId}` : null, () => getEvent(occurrence!.eventId), null as Detail | null);
  const [busy, setBusy] = useState(false);
  const e = detail.data && detail.data.id === occurrence?.eventId ? detail.data : null;

  async function act(fn: () => Promise<unknown>, done: boolean) {
    setBusy(true);
    try {
      await fn();
      onChanged();
      if (done) onClose();
      else void detail.reload();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={occurrence !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{occurrence?.title ?? 'Event'}</DialogTitle>
          <DialogDescription>
            {occurrence ? when(e as Detail, occurrence) : ''}
            {occurrence?.recurring ? ' · repeats' : ''}
          </DialogDescription>
        </DialogHeader>
        {e && occurrence && (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-muted-foreground">
              {e.calendarName} ({KIND_LABEL[e.calendarKind]}) · organised by {e.organizerName}
            </p>
            {e.roomName && (
              <p className="flex items-center gap-1 text-body">
                <Icon name="meeting_room" size={16} className="text-muted-foreground" /> {e.roomName}
              </p>
            )}
            {e.location && (
              <p className="flex items-center gap-1 text-body">
                <Icon name="location_on" size={16} className="text-muted-foreground" /> {e.location}
              </p>
            )}
            {e.description && <p className="whitespace-pre-wrap text-body">{e.description}</p>}
            {e.attendees.length > 1 && (
              <section aria-label="Guests">
                <h3 className="text-xs font-semibold text-foreground">Guests</h3>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {e.attendees.map((a) => (
                    <li key={a.membershipId} className="flex justify-between gap-3">
                      <span className="text-foreground">{a.name}</span>
                      <span className="text-muted-foreground">{RESPONSE_LABEL[a.response]}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {e.myResponse && e.organizerId !== undefined && (
              <div role="group" aria-label="Your answer" className="flex items-center gap-1">
                <span className="mr-1 text-xs text-muted-foreground">Going?</span>
                {(['accepted', 'tentative', 'declined'] as const).map((r) => (
                  <Button
                    key={r}
                    size="sm"
                    variant={e.myResponse === r ? 'primary' : 'secondary'}
                    aria-pressed={e.myResponse === r}
                    disabled={busy}
                    onClick={() => void act(() => respondToEvent(e.id, r), false)}
                  >
                    {r === 'accepted' ? 'Yes' : r === 'tentative' ? 'Maybe' : 'No'}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
        {e && <MeetingPanel eventId={e.id} canEdit={e.canEdit} />}
        <DialogFooter>
          {e?.canEdit && occurrence?.recurring && (
            <Button variant="ghost" disabled={busy} onClick={() => void act(() => skipOccurrence(e.id, occurrence.startsAt), true)}>
              Skip this one
            </Button>
          )}
          {e?.canEdit && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (window.confirm(occurrence?.recurring ? 'Delete every occurrence of this event?' : 'Delete this event?')) void act(() => deleteEvent(e.id), true);
              }}
            >
              Delete
            </Button>
          )}
          {e?.canEdit && (
            <Button
              variant="secondary"
              onClick={() => {
                onClose();
                onEdit(e);
              }}
            >
              Edit
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
