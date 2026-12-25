'use client';

import { useState } from 'react';
import { Badge, Button, Field, FormRow, Input, List, ListRow, Section, StatGroup } from '@company-brain/design-system';

import { ago, dateTime, platform, type Pause, type WorkspaceDetail } from '@/lib/platform';

import type { StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { DeadEvents, PauseList } from './operations-pages';
import { useLoad } from './use-load';

type Then = (done: string, run: (reason: string) => Promise<unknown>) => (reason: string) => Promise<void>;
type Props = { ws: WorkspaceDetail; ask: (a: StaffAction) => void; then: Then };

const kindNames = { ai: 'AI', mail: 'outgoing mail' } as const;

/** Mail and integration health, this workspace's pauses and its failed events: counts and states, never content. */
export function WorkspaceOperations({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(
    () =>
      Promise.all([platform.mailHealth(ws.id), platform.failingIntegrations(ws.id), platform.pauses(ws.id), platform.deadEvents(ws.id)]),
    [ws.id],
  );
  const manage = may('WORKSPACE_MANAGE');
  if (!data) return <LoadState error={error} retry={reload} />;
  const [mail, integrations, pauses, dead] = data;
  const after = (done: string, run: (reason: string) => Promise<unknown>) =>
    then(done, async (r) => {
      await run(r);
      await reload();
    });
  const open = pauses.filter((p) => !p.endedAt);
  const paused = (kind: 'ai' | 'mail') => open.some((p) => p.kind === kind);
  const pause = (kind: 'ai' | 'mail') =>
    ask({
      title: `Pause ${kindNames[kind]} for ${ws.name}`,
      description:
        kind === 'ai'
          ? 'People asking for AI are told it is paused. Everything else keeps working.'
          : 'Outgoing mail is held and goes out when the pause ends. Mail still arrives. The workspace’s audit log records it.',
      confirmLabel: 'Pause',
      danger: true,
      run: after(`${kindNames[kind]} is paused for ${ws.name}.`, (r) => platform.pauseWorkspace(ws.id, kind, r)),
    });
  const endPause = (p: Pause) =>
    ask({
      title: `End the ${kindNames[p.kind]} pause`,
      description: p.workspaceId ? 'It works again within a few seconds.' : 'This pause covers every workspace. End it from Operations.',
      confirmLabel: 'End pause',
      run: after('The pause has ended.', (r) => platform.endPause(p.id, r)),
    });

  return (
    <>
      <Section
        title="Pauses"
        actions={
          manage && (
            <span className="flex gap-2">
              {!paused('ai') && (
                <Button size="sm" variant="secondary" onClick={() => pause('ai')}>
                  Pause AI
                </Button>
              )}
              {!paused('mail') && (
                <Button size="sm" variant="secondary" onClick={() => pause('mail')}>
                  Pause mail
                </Button>
              )}
            </span>
          )
        }
      >
        <PauseList pauses={pauses.slice(0, 10)} onEnd={manage ? endPause : undefined} />
      </Section>

      <Section
        title="Mail"
        description={
          mail.ownServerMailboxes > 0
            ? `${mail.ownServerMailboxes} mailboxes send through their own server, which doesn't report bounces.`
            : undefined
        }
      >
        <StatGroup
          stats={[
            {
              label: 'Mailboxes',
              value: mail.mailboxes,
              sub: mail.needingAttention > 0 ? `${mail.needingAttention} need attention` : 'All connected',
            },
            {
              label: 'Slowest sync',
              value: ago(mail.worstLagSeconds),
              sub: 'since the last check',
            },
            {
              label: 'Waiting to send',
              value: mail.queued,
              sub: mail.oldestQueuedSeconds == null ? 'Nothing waiting' : `oldest ${ago(mail.oldestQueuedSeconds)}`,
            },
            {
              label: 'Sent today',
              value: mail.sentDay,
              sub: `${mail.failedDay} failed`,
            },
            {
              label: 'Bounces this week',
              value: mail.bouncesWeek,
              sub: `${mail.complaintsWeek} spam reports`,
            },
            { label: 'Domains broken', value: mail.brokenDomains },
          ]}
        />
      </Section>

      <Section title="Integrations failing">
        {integrations.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every connection is working.</p>
        ) : (
          <List aria-label="Integrations failing">
            {integrations.map((i) => (
              <ListRow
                key={i.id}
                title={<span className="capitalize">{i.provider}</span>}
                detail={`Since ${dateTime(i.since)} · ${i.failures} failures${i.lastError ? ` · ${i.lastError}` : ''}`}
                meta={<Badge variant={i.status === 'error' ? 'danger' : 'warning'}>{i.status === 'error' ? 'Failing' : 'Degraded'}</Badge>}
              />
            ))}
          </List>
        )}
      </Section>

      <Section
        title="Failed events"
        actions={
          manage &&
          dead.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                ask({
                  title: `Retry ${ws.name}'s failed events`,
                  description: 'They go back in the queue with their retries reset.',
                  confirmLabel: 'Retry all',
                  run: after('Back in the queue.', (r) => platform.retryEvents({ workspaceId: ws.id, ids: null }, r)),
                })
              }
            >
              Retry all
            </Button>
          )
        }
      >
        <DeadEvents
          events={dead}
          onRetry={
            manage
              ? (ids, label) =>
                  ask({
                    title: `Retry ${label}`,
                    description: 'It goes back in the queue.',
                    confirmLabel: 'Retry',
                    run: after('Back in the queue.', (r) => platform.retryEvents({ workspaceId: ws.id, ids }, r)),
                  })
              : undefined
          }
        />
      </Section>
    </>
  );
}

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');

/** When the trial ends. Moving it later lifts the read-only an ended trial set. */
export function TrialSection({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const [ends, setEnds] = useState(day(ws.trialEndsAt));
  const ended = ws.trialEndsAt != null && new Date(ws.trialEndsAt) <= new Date();
  return (
    <Section
      title="Trial"
      description={
        ws.trialEndsAt == null
          ? 'No end date is set.'
          : ended
            ? `Ended ${dateTime(ws.trialEndsAt)}. The workspace is read-only until it chooses a plan.`
            : `Ends ${dateTime(ws.trialEndsAt)}.`
      }
    >
      {may('BILLING_MANAGE') && (
        <FormRow className="items-end">
          <Field id="trial-ends" label="Trial ends on" className="w-48">
            <Input id="trial-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </Field>
          <Button
            variant="secondary"
            disabled={!ends || ends === day(ws.trialEndsAt)}
            onClick={() =>
              ask({
                title: 'Change when the trial ends',
                description: 'The workspace’s audit log records the new date.',
                confirmLabel: 'Change',
                run: then('Trial end changed.', (r) => platform.changeTrial(ws.id, new Date(`${ends}T23:59:59`).toISOString(), r)),
              })
            }
          >
            Change
          </Button>
        </FormRow>
      )}
    </Section>
  );
}
