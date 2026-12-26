'use client';

import { useState } from 'react';
import { Avatar, AvatarFallback, Badge, Button, Field, Segmented, Textarea, toast } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { HEALTH_TONE } from '@/components/work/project-health';
import { errorMessage } from '@/lib/api';
import { checkInGoal, goalActivity, type GoalActivityEntry } from '@/lib/planning';
import { HEALTH_LABEL, type Health } from '@/lib/portfolios';
import { useData } from '@/lib/use-data';

const HEALTHS: { value: Health; label: string }[] = [
  { value: 'on_track', label: HEALTH_LABEL.on_track },
  { value: 'at_risk', label: HEALTH_LABEL.at_risk },
  { value: 'off_track', label: HEALTH_LABEL.off_track },
];

const KIND: Record<string, string> = { project: 'project', task: 'task', milestone: 'milestone' };

/** What a history line says, after the person's name. */
export function describeGoalEvent(e: GoalActivityEntry): string {
  const d = e.details ?? {};
  const kr = d.keyResult ? `“${String(d.keyResult)}”` : 'a key result';
  switch (e.action) {
    case 'goal.created':
      return 'created the goal';
    case 'goal.updated': {
      const parts: string[] = [];
      if (d.title) parts.push(`renamed it “${String(d.title)}”`);
      if (d.description) parts.push('updated the description');
      if (d.level) parts.push('changed who it is for');
      if (d.period) parts.push('changed its dates');
      if (d.parent) parts.push(d.parent === 'none' ? 'made it a top-level goal' : 'moved it under another goal');
      return parts.length ? parts.join(', ') : 'updated the goal';
    }
    case 'goal.owner_changed':
      return 'changed the owner';
    case 'goal.progress_set':
      return `set progress to ${String(d.progress)}% by hand`;
    case 'goal.progress_cleared':
      return 'went back to working out progress';
    case 'goal.archived':
      return 'archived the goal';
    case 'goal.restored':
      return 'restored the goal';
    case 'goal.key_result_added':
      return `added the key result ${kr}`;
    case 'goal.key_result_removed':
      return `removed the key result ${kr}`;
    case 'goal.key_result_updated':
      if (d.value !== undefined) return d.value === 'cleared' ? `cleared the value of ${kr}` : `updated ${kr} to ${String(d.value)}`;
      if (d.progress !== undefined) return d.progress === 'worked out' ? `went back to working out ${kr}` : `set ${kr} to ${String(d.progress)}% by hand`;
      return d.title ? `renamed ${kr} to “${String(d.title)}”` : `changed how ${kr} is measured`;
    case 'goal.linked':
      return `linked the ${KIND[String(d.type)] ?? 'work'} ${String(d.label ?? 'Private work')} to ${kr}`;
    case 'goal.unlinked':
      return `unlinked the ${KIND[String(d.type)] ?? 'work'} ${String(d.label ?? 'Private work')} from ${kr}`;
    default:
      return 'changed the goal';
  }
}

/** A goal's check-ins and history, newest first, with a composer for whoever may edit the goal. */
export function GoalActivity({ goalId, canEdit, onPosted }: { goalId: string; canEdit: boolean; onPosted: () => void }) {
  const entries = useData(`goal-activity-${goalId}`, () => goalActivity(goalId), [] as GoalActivityEntry[]);
  const list = Array.isArray(entries.data) ? entries.data : [];
  const [health, setHealth] = useState<Health>('on_track');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await checkInGoal(goalId, { health, body: note.trim() });
      setNote('');
      await entries.reload();
      onPosted();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {canEdit && (
        <form onSubmit={post} aria-label="Check in" className="space-y-3 rounded-lg border border-border p-4">
          <Segmented label="How it is going" value={health} onChange={setHealth} options={HEALTHS} />
          <Field id={`checkin-${goalId}`} label="Note">
            <Textarea id={`checkin-${goalId}`} rows={3} maxLength={5000} placeholder="What moved, what is in the way" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={busy}>Post check-in</Button>
          </div>
        </form>
      )}
      {entries.error && <p role="alert" className="text-sm text-destructive">{entries.error}</p>}
      {entries.data && list.length === 0 && <p className="text-sm text-muted-foreground">No check-ins or changes yet.</p>}
      {list.length > 0 && (
        <ol aria-label="Goal history" className="space-y-2">
          {list.map((e) =>
            e.kind === 'update' ? (
              <li key={e.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-center gap-2 text-sm">
                  <Avatar size="sm"><AvatarFallback name={e.actorName} /></Avatar>
                  <span className="font-medium text-foreground">{e.actorName}</span>
                  <span className="text-muted-foreground">checked in</span>
                  {e.health && <Badge variant={HEALTH_TONE[e.health]} dot>{HEALTH_LABEL[e.health]}</Badge>}
                  {e.progress !== null && <span className="text-xs text-muted-foreground">at {e.progress}%</span>}
                  <time dateTime={e.at} className="ml-auto text-xs text-muted-foreground">{timeAgo(e.at)}</time>
                </div>
                {e.body && <FormattedText text={e.body} className="mt-2" />}
              </li>
            ) : (
              <li key={e.id} className="px-1 py-1 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{e.actorName}</span> {describeGoalEvent(e)} · <time dateTime={e.at}>{timeAgo(e.at)}</time>
              </li>
            ),
          )}
        </ol>
      )}
    </div>
  );
}
