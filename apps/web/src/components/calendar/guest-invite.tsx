'use client';

import { useEffect, useState } from 'react';
import { Button, Icon } from '@company-brain/design-system';

import { AuthCard } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { answerInvite, getInvite, RESPONSE_LABEL, type PublicInvite } from '@/lib/calendar';
import { browserZone, timeIn, zoneShort } from '@/lib/calendar-time';

import { whenText } from './event-peek';

const ANSWERS = [
  { value: 'accepted', label: 'Yes, I’m going' },
  { value: 'tentative', label: 'Maybe' },
  { value: 'declined', label: 'No' },
] as const;

/** The page a guest from outside opens from their invitation email: when and where, and their answer. No sign-in. */
export function GuestInvite({ token }: { token: string }) {
  const [invite, setInvite] = useState<PublicInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [zone, setZone] = useState('UTC');
  useEffect(() => setZone(browserZone()), []);

  useEffect(() => {
    getInvite(token)
      .then(setInvite)
      .catch((e) => setError(errorMessage(e)));
  }, [token]);

  async function answer(r: 'accepted' | 'tentative' | 'declined') {
    setBusy(true);
    try {
      setInvite(await answerInvite(token, r));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (error && !invite) {
    return (
      <AuthCard title="This invitation can’t be opened" description={error}>
        <p className="text-sm text-muted-foreground">Ask the person who invited you to send it again.</p>
      </AuthCard>
    );
  }
  if (!invite) {
    return (
      <AuthCard title="Opening your invitation…">
        <p role="status" className="text-sm text-muted-foreground">
          One moment.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={invite.title} description={`${invite.organizerName} (${invite.workspaceName}) invited ${invite.guestName || 'you'}.`}>
      <div className="space-y-3 text-sm">
        <p className="flex items-start gap-2 text-body">
          <Icon name="schedule" size={18} className="shrink-0 text-muted-foreground" />
          <span>
            {whenText(invite, zone)} {!invite.allDay && <span className="text-muted-foreground">({zoneShort(zone)})</span>}
            {invite.recurring && <span className="block text-xs text-muted-foreground">Repeats; your answer is for every date.</span>}
            {!invite.allDay && invite.timeZone !== zone && (
              <span className="block text-xs text-muted-foreground">
                {timeIn(invite.startsAt, invite.timeZone)} – {timeIn(invite.endsAt, invite.timeZone)} in {invite.timeZone}
              </span>
            )}
          </span>
        </p>
        {invite.location && (
          <p className="flex items-start gap-2 text-body">
            <Icon name="location_on" size={18} className="shrink-0 text-muted-foreground" />
            {invite.location}
          </p>
        )}
        {invite.videoUrl && (
          <Button asChild variant="secondary" className="w-full">
            <a href={invite.videoUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="videocam" size={18} /> Join the call
            </a>
          </Button>
        )}
        <div role="group" aria-label="Your answer" className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">Your answer: {RESPONSE_LABEL[invite.response]}</p>
          <div className="flex flex-wrap gap-2">
            {ANSWERS.map((a) => (
              <Button key={a.value} variant={invite.response === a.value ? 'primary' : 'secondary'} aria-pressed={invite.response === a.value} disabled={busy} onClick={() => void answer(a.value)}>
                {a.label}
              </Button>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </AuthCard>
  );
}
