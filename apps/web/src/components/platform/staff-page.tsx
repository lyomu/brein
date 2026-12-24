'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dropdown,
  Field,
  Icon,
  Input,
  List,
  ListRow,
  Page,
  Section,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { dateTime, platform, roleNames, roleOptions, type StaffMember } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

export function StaffPage() {
  const { me, may } = useStaff();
  const { data, error, reload } = useLoad(platform.staff);
  const [action, setAction] = useState<StaffAction | null>(null);
  /** Which extra fields the open dialog shows. */
  const [form, setForm] = useState<'invite' | 'role' | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('support');
  const [link, setLink] = useState<string | null>(null);
  const manage = may('STAFF_MANAGE');

  const done = (message: string, r?: { approval?: unknown; link?: string | null } | void) => {
    if (r?.link) setLink(r.link);
    toast.success(r?.approval ? 'This needs approval. See Approvals.' : message);
    return reload();
  };
  const ask = (a: StaffAction) => {
    setForm(null);
    setAction(a);
  };

  const inviteAction: StaffAction = {
    title: 'Invite someone to the platform team',
    description: 'They get a link that works once, for 72 hours. They will need an authenticator app.',
    confirmLabel: 'Send invitation',
    run: async (reason) => done(`Invitation sent to ${email}.`, await platform.invite(email, role, reason)),
  };
  const roleAction = (m: StaffMember): StaffAction => ({
    title: `Change ${m.name}’s role`,
    description: 'They are signed out and get the new role when they sign in again. Making or removing an Owner needs approval.',
    confirmLabel: 'Change role',
    run: async (reason) => done(`${m.name} is now ${roleNames[role as StaffMember['role']]}.`, await platform.setRole(m.id, role, reason)),
  });
  // The open dialog reads the latest email and role, so it is rebuilt from the member it was opened for.
  const [roleFor, setRoleFor] = useState<StaffMember | null>(null);
  const shown = form === 'invite' ? inviteAction : form === 'role' && roleFor ? roleAction(roleFor) : action;
  const close = () => {
    setForm(null);
    setAction(null);
  };

  return (
    <Page
      title="Staff"
      description="The people who run Company Brain. Their accounts are separate from any workspace."
      actions={
        manage && (
          <Button
            onClick={() => {
              setEmail('');
              setRole('support');
              setForm('invite');
            }}
          >
            Invite
          </Button>
        )
      }
    >
      {link && (
        <Section title="Share this link yourself" description="The email didn’t send. The link works once and expires in 72 hours.">
          <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
        </Section>
      )}
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <>
          <List aria-label="Staff">
            {data.members.map((m) => (
              <ListRow
                key={m.id}
                title={m.id === me.id ? `${m.name} (you)` : m.name}
                detail={m.email}
                meta={
                  <>
                    {m.disabled && <Badge variant="warning">Turned off</Badge>}
                    {!m.twoStep && <Badge variant="warning">No two-step yet</Badge>}
                    <Badge>{roleNames[m.role]}</Badge>
                    <span>{m.lastLoginAt ? `Signed in ${dateTime(m.lastLoginAt)}` : 'Never signed in'}</span>
                  </>
                }
                actions={
                  manage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${m.name}`}>
                          <Icon name="more_horiz" size={18} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            setRole(m.role);
                            setRoleFor(m);
                            setForm('role');
                          }}
                        >
                          Change role
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => ask({ title: `Sign ${m.name} out everywhere`, description: 'They can sign in again.', confirmLabel: 'Sign out', run: async (r) => done('Signed out everywhere.', await platform.endSessions(m.id, r)) })}>
                          Sign out everywhere
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => ask({ title: `Reset ${m.name}’s two-step verification`, description: 'For a lost phone. Check it is really them first: they set up a new authenticator the next time they sign in with their password.', confirmLabel: 'Reset two-step', danger: true, run: async (r) => done('Two-step reset.', await platform.resetTwoStep(m.id, r)) })}>
                          Reset two-step
                        </DropdownMenuItem>
                        {m.disabled ? (
                          <DropdownMenuItem onSelect={() => ask({ title: `Turn ${m.name}’s account back on`, description: m.role === 'owner' ? 'They come back as Read-only. Making them an Owner again needs approval.' : 'They can sign in again with the same role.', confirmLabel: 'Turn on', run: async (r) => done('Account turned on.', await platform.enable(m.id, r)) })}>
                            Turn on
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => ask({ title: `Turn off ${m.name}’s account`, description: m.role === 'owner' ? 'Removing an Owner needs approval.' : 'They are signed out at once and can’t sign in.', confirmLabel: 'Turn off', danger: true, run: async (r) => done('Account turned off.', await platform.disable(m.id, r)) })}>
                            Turn off
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                }
              />
            ))}
          </List>
          {data.invitations.length > 0 && (
            <Section title="Waiting to join">
              <List aria-label="Invitations">
                {data.invitations.map((i) => (
                  <ListRow
                    key={i.id}
                    title={i.email}
                    detail={`Invited by ${i.invitedBy}`}
                    meta={
                      <>
                        <Badge>{roleNames[i.role]}</Badge>
                        <span>Expires {dateTime(i.expiresAt)}</span>
                      </>
                    }
                    actions={
                      manage && (
                        <Button size="sm" variant="ghost" aria-label={`Withdraw the invitation to ${i.email}`} onClick={() => platform.revokeInvitation(i.id).then(() => done('Invitation withdrawn.'), (e) => toast.error(errorMessage(e)))}>
                          Withdraw
                        </Button>
                      )
                    }
                  />
                ))}
              </List>
            </Section>
          )}
        </>
      )}
      <ActionDialog action={shown} onClose={close}>
        {form === 'invite' && (
          <Field id="staff-email" label="Email">
            <Input id="staff-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        )}
        {form && (
          <Field id="staff-role" label="Role">
            <Dropdown id="staff-role" value={role} options={roleOptions} onChange={setRole} />
          </Field>
        )}
      </ActionDialog>
    </Page>
  );
}
