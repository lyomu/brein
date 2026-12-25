'use client';

import { useState } from 'react';
import { Button, cn, Icon, Switch, toast, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { MeetingSummary } from '@/components/planning/meeting-panel';
import { errorMessage } from '@/lib/api';
import {
  createEvent,
  describeRepeat,
  getEvent,
  KIND_LABEL,
  reminderLabel,
  respondToEvent,
  RESPONSE_LABEL,
  setMyReminders,
  type CalendarEvent,
  type CalendarInfo,
  type EventDetail,
  type Scope,
} from '@/lib/calendar';
import { dayLabel, keyAdd, timeIn, wall, zoneShort } from '@/lib/calendar-time';
import { useData } from '@/lib/use-data';

import { eventTone, type ScopeAsk } from './calendar-ui';

/** How an occurrence reads: "Thursday, 10 March · 10:00 – 11:00". */
export function whenText(e: Pick<CalendarEvent, 'startsAt' | 'endsAt' | 'allDay'>, zone: string) {
  if (e.allDay) {
    const first = e.startsAt.slice(0, 10);
    const last = keyAdd(e.endsAt.slice(0, 10), -1);
    const f = dayLabel(first, { weekday: 'long', day: 'numeric', month: 'long' });
    return last > first ? `${f} – ${dayLabel(last, { weekday: 'long', day: 'numeric', month: 'long' })}` : f;
  }
  const s = wall(e.startsAt, zone);
  const f = wall(e.endsAt, zone);
  const day = dayLabel(s.key, { weekday: 'long', day: 'numeric', month: 'long' });
  if (s.key !== f.key) return `${day}, ${timeIn(e.startsAt, zone)} – ${dayLabel(f.key, { weekday: 'short', day: 'numeric', month: 'short' })}, ${timeIn(e.endsAt, zone)}`;
  return `${day} · ${timeIn(e.startsAt, zone)} – ${timeIn(e.endsAt, zone)}`;
}

/**
 * The card an event opens into: when, where, the link to join, who is coming, your answer, and
 * (if it is yours to change) edit, duplicate and delete.
 */
export function EventPeek({
  occurrence,
  zone,
  calendars,
  meId,
  onClose,
  onChanged,
  onEdit,
  onDelete,
  ask,
}: {
  occurrence: CalendarEvent;
  zone: string;
  calendars: CalendarInfo[];
  meId: string;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (e: CalendarEvent, scope?: Scope) => void;
  onDelete: (e: CalendarEvent, scope?: Scope) => void;
  ask: (a: ScopeAsk) => void;
}) {
  const away = occurrence.kind === 'out_of_office';
  const detail = useData(away ? null : `event-${occurrence.eventId}`, () => getEvent(occurrence.eventId), null as EventDetail | null);
  const e = detail.data && detail.data.id === occurrence.eventId ? detail.data : null;
  const [busy, setBusy] = useState(false);
  const tone = eventTone(occurrence, calendars);

  async function act(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    try {
      await fn();
      onChanged();
      void detail.reload();
      after?.();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const edit = () => {
    if (occurrence.recurring) ask({ title: 'Edit repeating event', action: 'Edit', onPick: (s) => onEdit(occurrence, s) });
    else onEdit(occurrence);
  };
  const remove = () => {
    if (occurrence.recurring) ask({ title: 'Delete repeating event', action: 'Delete', onPick: (s) => onDelete(occurrence, s) });
    else if (window.confirm(`Delete “${occurrence.title}”?`)) onDelete(occurrence);
  };
  const duplicate = () =>
    e &&
    void act(
      () =>
        createEvent({
          title: `${e.title} (copy)`,
          description: e.description,
          location: e.location,
          startsAt: occurrence.startsAt,
          endsAt: occurrence.endsAt,
          allDay: e.allDay,
          timeZone: e.timeZone,
          videoUrl: e.videoUrl ?? undefined,
          reminders: e.reminders,
          attendeeIds: e.attendees.map((a) => a.membershipId).filter((m) => m !== meId),
          calendarId: e.calendarKind === 'personal' ? undefined : e.calendarId,
        }),
      () => {
        toast('Copy added.');
        onClose();
      },
    );

  const ownZone = !occurrence.allDay && occurrence.timeZone && occurrence.timeZone !== zone ? occurrence.timeZone : null;
  const going = e?.attendees.filter((a) => a.response === 'accepted').length ?? 0;
  const attending = e?.attendees.some((a) => a.membershipId === meId) ?? false;

  return (
    <div className="max-h-[min(36rem,80vh)] overflow-y-auto">
      <div className="flex items-center justify-end gap-0.5 border-b border-border px-2 py-1.5">
        {e?.canEdit && (
          <>
            <IconButton label="Edit" icon="edit" onClick={edit} />
            <IconButton label="Duplicate" icon="content_copy" onClick={duplicate} disabled={busy} />
            <IconButton label="Delete" icon="delete" onClick={remove} disabled={busy} />
          </>
        )}
        <IconButton label="Close" icon="close" onClick={onClose} />
      </div>
      <div className="space-y-3 p-4 text-sm">
        <div className="flex gap-3">
          <span aria-hidden="true" className={cn('mt-1.5 size-3 shrink-0 rounded-sm', tone.dot)} />
          <div className="min-w-0">
            <h2 className="text-lg font-medium leading-snug text-foreground">{occurrence.title}</h2>
            <p className="text-body">{whenText(occurrence, zone)}</p>
            {ownZone && (
              <p className="text-xs text-muted-foreground">
                {timeIn(occurrence.startsAt, ownZone)} – {timeIn(occurrence.endsAt, ownZone)} {zoneShort(ownZone)} ({ownZone})
              </p>
            )}
            {occurrence.recurring && e && <p className="text-xs text-muted-foreground">{describeRepeat(e.recurrence, e.allDay ? e.startsAt.slice(0, 10) : wall(e.startsAt, e.timeZone ?? zone).key)}</p>}
            {occurrence.changed && <p className="text-xs text-muted-foreground">This date was changed on its own.</p>}
          </div>
        </div>

        {away && <p className="text-body">Away. Approved leave shows as out of office; the type and reason stay private.</p>}

        {occurrence.videoUrl && (
          <Button asChild className="w-full">
            <a href={occurrence.videoUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="videocam" size={18} /> Join the call
            </a>
          </Button>
        )}
        {(e?.roomName || occurrence.location) && (
          <p className="flex items-start gap-2 text-body">
            <Icon name="location_on" size={18} className="shrink-0 text-muted-foreground" />
            <span>{[e?.roomName, occurrence.location].filter(Boolean).join(' · ')}</span>
          </p>
        )}
        {e && e.attendees.length + (e.guests?.length ?? 0) > 1 && (
          <section aria-label="Guests" className="flex items-start gap-2">
            <Icon name="group" size={18} className="shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-body">
                {e.attendees.length + (e.guests?.length ?? 0)} guests · {going} going
              </p>
              <ul className="mt-1 space-y-0.5">
                {e.attendees.map((a) => (
                  <li key={a.membershipId} className="flex justify-between gap-3">
                    <span className="truncate text-foreground">
                      {a.name}
                      {a.membershipId === e.organizerId && <span className="text-muted-foreground"> · organiser</span>}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{RESPONSE_LABEL[a.response]}</span>
                  </li>
                ))}
                {(e.guests ?? []).map((g) => (
                  <li key={g.id} className="flex justify-between gap-3">
                    <span className="truncate text-foreground">{g.name || g.email}</span>
                    <span className="shrink-0 text-muted-foreground">{RESPONSE_LABEL[g.response]}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
        {e?.description && (
          <p className="flex items-start gap-2">
            <Icon name="notes" size={18} className="shrink-0 text-muted-foreground" />
            <span className="whitespace-pre-wrap text-body">{e.description}</span>
          </p>
        )}
        {e && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Icon name="calendar_today" size={16} />
            {e.calendarName} ({KIND_LABEL[e.calendarKind]}) · organised by {e.organizerName}
          </p>
        )}
        {e && attending && (e.reminders?.length ?? 0) > 0 && (
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="peek-remind" className="flex items-center gap-2 text-body">
              <Icon name="notifications" size={18} className="text-muted-foreground" />
              Remind me {e.reminders!.map(reminderLabel).join(', ').toLowerCase()}
            </label>
            <Switch id="peek-remind" checked={!e.myRemindersOff} disabled={busy} onCheckedChange={(on) => void act(() => setMyReminders(e.id, !on))} />
          </div>
        )}
        {e && <MeetingSummary eventId={e.id} canEdit={e.canEdit} />}
      </div>
      {e && e.myResponse && e.organizerId !== meId && (
        <div role="group" aria-label="Your answer" className="flex items-center gap-1 border-t border-border px-4 py-2">
          <span className="mr-auto text-xs text-muted-foreground">Going?</span>
          {(['accepted', 'tentative', 'declined'] as const).map((r) => (
            <Button
              key={r}
              size="sm"
              variant={e.myResponse === r ? 'primary' : 'secondary'}
              aria-pressed={e.myResponse === r}
              disabled={busy}
              onClick={() => void act(() => respondToEvent(e.id, r))}
            >
              {r === 'accepted' ? 'Yes' : r === 'tentative' ? 'Maybe' : 'No'}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function IconButton({ label, icon, onClick, disabled }: { label: string; icon: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} disabled={disabled}>
          <Icon name={icon} size={18} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
