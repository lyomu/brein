'use client';

import { useRef, useState } from 'react';
import { Badge, Button, Field, Input, List, ListRow, Section } from '@company-brain/design-system';

import { supportPageName } from '@/lib/support-access';
import { dateTime, platform, type PermissionAnswer, type SupportGrant, type SupportLink, type SupportSession, type WorkspaceDetail } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

export const areaNames: Record<string, string> = {
  work: 'Projects, tasks and shared wiki pages',
  settings: 'Settings, roles and integrations',
};

const grantStatus: Record<SupportGrant['status'], { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  requested: { label: 'Waiting for the workspace', variant: 'warning' },
  active: { label: 'Active', variant: 'success' },
  declined: { label: 'Declined', variant: 'neutral' },
  revoked: { label: 'Revoked', variant: 'danger' },
  expired: { label: 'Expired', variant: 'neutral' },
};

const endReasons: Record<string, string> = { left: 'Left', revoked: 'Revoked by the workspace', expired: 'Time ran out' };

/**
 * Support access to one workspace (ADR 0041 decisions 29-35): ask for it, start a read-only session on access the workspace gave,
 * see each page a session opened, and check whether someone could open a link. Paths and rules only, never what was on the page.
 */
export function WorkspaceSupport({ ws }: { ws: WorkspaceDetail }) {
  const { may } = useStaff();
  const manage = may('WORKSPACE_MANAGE');
  const { data, error, reload } = useLoad(() => platform.support(ws.id), [ws.id]);
  const [action, setAction] = useState<StaffAction | null>(null);
  const [checking, setChecking] = useState(false);
  const [link, setLink] = useState<SupportLink | null>(null);
  const [answer, setAnswer] = useState<(PermissionAnswer & { email: string; link: string }) | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const fields = useRef({ email: '', link: '' });
  const [email, setEmail] = useState('');
  const [target, setTarget] = useState('');

  if (!data) return <LoadState error={error} retry={reload} />;
  const usable = data.grants.filter((g) => g.usable);
  const waiting = data.grants.some((g) => g.status === 'requested');

  const ask = () =>
    setAction({
      title: `Ask ${ws.name} for support access`,
      description:
        'Its owners and admins are emailed your reason and answer in Administration > Support access. They choose what you can open and for how long, up to 72 hours.',
      confirmLabel: 'Ask for access',
      run: async (reason) => {
        await platform.askSupportAccess(ws.id, reason);
        await reload();
      },
    });

  const start = (g: SupportGrant) =>
    setAction({
      title: `Start a support session in ${ws.name}`,
      description: `Read-only, until ${g.expiresAt ? dateTime(g.expiresAt) : 'the access ends'}: ${g.areas.map((a) => areaNames[a] ?? a).join('; ')}. The workspace's admins are told, and every page you open is logged.`,
      confirmLabel: 'Start session',
      run: async (reason) => {
        setLink(await platform.startSupport(ws.id, g.id, reason));
        await reload();
      },
    });

  const check = () => {
    setEmail('');
    setTarget('');
    fields.current = { email: '', link: '' };
    setChecking(true);
    setAction({
      title: 'Check a permission',
      description: 'Says whether this person could open the link, and the sharing rule that decides it. You won’t see what is there.',
      confirmLabel: 'Check',
      run: async (reason) => {
        const { email: who, link: where } = fields.current;
        setAnswer({ ...(await platform.checkPermission(ws.id, who, where, reason)), email: who, link: where });
      },
    });
  };

  const close = () => {
    setAction(null);
    setChecking(false);
  };

  return (
    <>
      <Section
        title="Support access"
        description="Support can open only what the workspace allows, read-only, for at most 72 hours. Chat, mail, meeting transcripts, AI history, HR, leave, reviews and finance are never open."
        actions={
          manage && (
            <span className="flex gap-2">
              {usable.length > 0 && (
                <Button size="sm" variant="secondary" onClick={check}>
                  Check a permission
                </Button>
              )}
              {!waiting && (
                <Button size="sm" variant="secondary" onClick={ask}>
                  Ask for access
                </Button>
              )}
            </span>
          )
        }
      >
        {link && (
          <p role="status" className="mb-4 rounded-md border border-border p-3 text-sm">
            Session ready until {dateTime(link.endsAt)}.{' '}
            <a className="font-medium underline" href={link.url} target="_blank" rel="noopener noreferrer" onClick={() => setLink(null)}>
              Open it on the workspace’s address
            </a>{' '}
            within a minute. The link works once.
          </p>
        )}
        {answer && (
          <div role="status" className="mb-4 rounded-md border border-border p-3 text-sm">
            <p className="font-medium">
              {answer.allowed ? `Yes, ${answer.email} can open it${answer.level ? ` as ${answer.level}` : ''}.` : `No, ${answer.email} can’t open it.`}
            </p>
            <p className="text-muted-foreground">{answer.rule}</p>
          </div>
        )}
        {data.grants.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has asked for or offered access yet.</p>
        ) : (
          <List aria-label="Support access">
            {data.grants.map((g) => (
              <ListRow
                key={g.id}
                title={g.offered ? 'Offered by the workspace' : `Asked by ${g.requestedBy ?? 'support'}`}
                detail={[
                  g.reason,
                  g.areas.length > 0 ? g.areas.map((a) => areaNames[a] ?? a).join('; ') : null,
                  g.expiresAt && g.status === 'active' ? `until ${dateTime(g.expiresAt)}` : null,
                  g.decidedBy ? `answered by ${g.decidedBy}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                meta={<Badge variant={grantStatus[g.status].variant}>{grantStatus[g.status].label}</Badge>}
                actions={
                  manage &&
                  g.usable && (
                    <Button size="sm" onClick={() => start(g)}>
                      Start session
                    </Button>
                  )
                }
              />
            ))}
          </List>
        )}
      </Section>

      <Section title="Sessions">
        {data.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No support session has been started here.</p>
        ) : (
          <List aria-label="Support sessions">
            {data.sessions.map((s) => (
              <SessionRow key={s.id} ws={ws} session={s} open={opened === s.id} onToggle={() => setOpened(opened === s.id ? null : s.id)} />
            ))}
          </List>
        )}
      </Section>

      <ActionDialog action={action} onClose={close}>
        {checking && (
          <>
            <Field id="check-email" label="Their email">
              <Input
                id="check-email"
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  fields.current.email = e.target.value;
                }}
              />
            </Field>
            <Field id="check-link" label="Link" hint="To a project, task or wiki page in this workspace.">
              <Input
                id="check-link"
                required
                autoComplete="off"
                aria-describedby="check-link-hint"
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  fields.current.link = e.target.value;
                }}
              />
            </Field>
          </>
        )}
      </ActionDialog>
    </>
  );
}

function SessionRow({ ws, session: s, open, onToggle }: { ws: WorkspaceDetail; session: SupportSession; open: boolean; onToggle: () => void }) {
  return (
      <ListRow
        title={`${s.staffName} · ${s.areas.map((a) => areaNames[a] ?? a).join('; ')}`}
        detail={`Started ${dateTime(s.startedAt)}${s.endedAt ? ` · ended ${dateTime(s.endedAt)}` : ` · until ${dateTime(s.endsAt)}`} · ${s.views} ${s.views === 1 ? 'read' : 'reads'}`}
        meta={
          s.endedAt ? (
            <Badge variant="neutral">{endReasons[s.endReason ?? ''] ?? 'Ended'}</Badge>
          ) : s.enteredAt ? (
            <Badge variant="warning" dot>
              In progress
            </Badge>
          ) : (
            <Badge variant="neutral">Link not used</Badge>
          )
        }
        actions={
          s.views > 0 && (
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={onToggle}>
              {open ? 'Hide pages' : 'Pages opened'}
            </Button>
          )
        }
      >
        {open && <SessionPages ws={ws} session={s.id} />}
      </ListRow>
  );
}

function SessionPages({ ws, session }: { ws: WorkspaceDetail; session: string }) {
  const { data, error, reload } = useLoad(() => platform.supportViews(ws.id, session), [ws.id, session]);
  if (!data) return <LoadState error={error} retry={reload} />;
  return (
    <ul aria-label="Pages opened" className="order-last basis-full space-y-1 py-2 pl-4 text-sm">
      {data.map((p) => (
        <li key={p.path} className="flex justify-between gap-4">
          <span title={p.path} className="truncate">
            {supportPageName(p.path).name}
          </span>
          <span className="shrink-0 text-muted-foreground">
            {dateTime(p.firstAt)}
            {p.times > 1 ? ` · ${p.times} times` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}
