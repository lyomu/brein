'use client';

import { useState } from 'react';
import { Button, Dropdown, Icon, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { createEvent, type CalendarInfo } from '@/lib/calendar';

import { whenText } from './event-peek';
import type { Slot } from './time-grid';

/** Google-style quick create at the slot you picked: a title, the calendar and a call link. More options opens the full editor. */
export function QuickCreate({
  slot,
  zone,
  calendars,
  onClose,
  onSaved,
  onMore,
}: {
  slot: Slot;
  zone: string;
  calendars: CalendarInfo[];
  onClose: () => void;
  onSaved: () => void;
  onMore: (slot: Slot, title: string, calendarId: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [calendarId, setCalendarId] = useState('');
  const [video, setVideo] = useState('');
  const [busy, setBusy] = useState(false);
  const writable = calendars.filter((c) => c.canEdit && c.kind !== 'personal');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await createEvent({
        title: title.trim(),
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        allDay: slot.allDay,
        timeZone: slot.allDay ? undefined : zone,
        calendarId: calendarId || undefined,
        ...(video.trim() ? { videoUrl: video.trim() } : {}),
      });
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 p-4">
      <div>
        <Label htmlFor="qc-title" className="sr-only">
          Title
        </Label>
        <Input id="qc-title" placeholder="Add a title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="text-base" />
      </div>
      <p className="flex items-center gap-2 text-sm text-body">
        <Icon name="schedule" size={18} className="text-muted-foreground" />
        {whenText(slot, zone)}
      </p>
      {writable.length > 0 && (
        <div className="flex items-center gap-2">
          <Icon name="calendar_today" size={18} className="text-muted-foreground" />
          <Dropdown
            aria-label="Calendar"
            size="sm"
            className="flex-1"
            value={calendarId}
            onChange={setCalendarId}
            options={[{ value: '', label: 'My calendar' }, ...writable.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </div>
      )}
      <div className="flex items-center gap-2">
        <Icon name="videocam" size={18} className="text-muted-foreground" />
        <Label htmlFor="qc-video" className="sr-only">
          Call link
        </Label>
        <Input id="qc-video" type="url" placeholder="Paste a call link (https://…)" value={video} maxLength={500} onChange={(e) => setVideo(e.target.value)} />
      </div>
      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={() => onMore(slot, title, calendarId)}>
          More options
        </Button>
        <Button type="submit" size="sm" disabled={busy || !title.trim()}>
          Save
        </Button>
      </div>
    </form>
  );
}
