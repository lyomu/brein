'use client';

import { useState } from 'react';
import { Badge, Button, EmptyState, Input, List, ListRow, Page, Section, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { dateTime, platform, type Approval } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

const outcome: Record<Approval['status'], string> = { pending: 'Waiting', done: 'Done', cancelled: 'Cancelled', expired: 'Expired' };

/** Why this person can't decide it yet, or null when they can. The API checks the same rules. */
export function blockedBecause(a: Approval, now = new Date()): string | null {
  if (!a.mine) return null;
  if (a.needsSecond) return 'Another Owner has to approve this, because you asked for it.';
  return new Date(a.readyAt) > now ? `You’re the only Owner who can decide, so it waits until ${dateTime(a.readyAt)}.` : null;
}

export function ApprovalsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(platform.approvals);
  const [action, setAction] = useState<StaffAction | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const decide = may('STAFF_MANAGE');
  const waiting = data?.filter((a) => a.status === 'pending') ?? [];
  const past = data?.filter((a) => a.status !== 'pending') ?? [];

  return (
    <Page title="Approvals" description="Deleting a workspace, changing who is an Owner and lifting a legal hold need a second Owner.">
      {link && (
        <Section title="Share this link yourself" description="The invitation email didn’t send. The link works once and expires in 72 hours.">
          <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
        </Section>
      )}
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <>
          {waiting.length === 0 ? (
            <EmptyState icon="approval" title="Nothing is waiting" description="Requests that need an Owner’s approval appear here." />
          ) : (
            <Section title="Waiting">
              <List aria-label="Waiting for approval">
                {waiting.map((a) => {
                  const blocked = blockedBecause(a);
                  return (
                    <ListRow key={a.id}>
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="text-foreground">{a.summary}</p>
                        <p className="text-xs text-muted-foreground">
                          {a.requestedBy}, {dateTime(a.createdAt)}: {a.reason}
                        </p>
                        {blocked && <p className="text-xs text-muted-foreground">{blocked}</p>}
                      </div>
                      {decide && (
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" aria-label={`Cancel: ${a.summary}`} onClick={() => platform.cancelApproval(a.id).then(() => { toast('Request cancelled.'); return reload(); }, (e) => toast.error(errorMessage(e)))}>
                            Cancel request
                          </Button>
                          <Button
                            size="sm"
                            disabled={!!blocked}
                            aria-label={`Approve: ${a.summary}`}
                            onClick={() =>
                              setAction({
                                title: 'Approve this request?',
                                description: `${a.summary}. ${a.requestedBy} asked for it: ${a.reason}. It happens as soon as you approve.`,
                                confirmLabel: 'Approve',
                                danger: a.action === 'delete_workspace',
                                reason: false,
                                run: async () => {
                                  const r = await platform.approve(a.id);
                                  if (r.link) setLink(r.link);
                                  toast.success('Approved and done.');
                                  await reload();
                                },
                              })
                            }
                          >
                            Approve
                          </Button>
                        </div>
                      )}
                    </ListRow>
                  );
                })}
              </List>
            </Section>
          )}
          {past.length > 0 && (
            <Section title="Decided">
              <List aria-label="Decided">
                {past.map((a) => (
                  <ListRow
                    key={a.id}
                    title={a.summary}
                    detail={`${a.requestedBy}: ${a.reason}`}
                    meta={
                      <>
                        <Badge variant={a.status === 'done' ? 'success' : 'default'}>{outcome[a.status]}</Badge>
                        {a.decidedBy && <span>{a.decidedBy}</span>}
                        {a.decidedAt && <span>{dateTime(a.decidedAt)}</span>}
                      </>
                    }
                  />
                ))}
              </List>
            </Section>
          )}
        </>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}
