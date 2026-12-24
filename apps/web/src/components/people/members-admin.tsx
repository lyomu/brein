'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Icon,
  List,
  ListRow,
  Section,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap, type Invitation, type Member } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { sampleDepartments, sampleInvitations, sampleLocations, sampleMembers } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { copyLink } from './invite-dialog';
import { PersonAvatar } from './person-avatar';
import { EditProfileDialog } from './profile-dialog';

const roleLabels: Record<string, string> = { owner: 'Owner', admin: 'Admin', manager: 'Manager', member: 'Member' };

function PendingInvitations({ invitations, onChanged }: { invitations: Invitation[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function resend(inv: Invitation) {
    setBusy(inv.id);
    try {
      const r = await unwrap(client.POST('/api/v1/invitations/{id}/resend', { params: { path: { id: inv.id } } }));
      if (r.mailed) toast.success(`Sent again to ${inv.email}.`);
      else toast(`The email could not be sent. Share the new link with ${inv.email}.`, { duration: 20_000, action: { label: 'Copy link', onClick: () => copyLink(r.link) } });
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function cancel(inv: Invitation) {
    if (!window.confirm(`Cancel the invitation to ${inv.email}? Its link stops working.`)) return;
    setBusy(inv.id);
    try {
      await unwrap(client.DELETE('/api/v1/invitations/{id}', { params: { path: { id: inv.id } } }));
      toast(`Invitation to ${inv.email} cancelled.`);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section title="Pending invitations" description="People who have not joined yet. Links work for 7 days.">
      <List>
        {invitations.map((inv) => {
          const expired = new Date(inv.expiresAt).getTime() < Date.now();
          return (
            <ListRow
              key={inv.id}
              leading={<Icon name="mail" size={18} className="text-muted-foreground" />}
              title={inv.email}
              detail={[inv.jobTitle, `Invited by ${inv.invitedBy}`, `${expired ? 'expired' : 'expires'} ${shortDate(inv.expiresAt)}`].filter(Boolean).join(' · ')}
              meta={
                <>
                  {expired && <Badge variant="warning">Expired</Badge>}
                  <Badge variant="neutral">{inv.kind === 'guest' ? 'Guest' : (roleLabels[inv.roleKey ?? 'member'] ?? inv.roleKey)}</Badge>
                </>
              }
              actions={
                <>
                  <Button variant="secondary" size="sm" disabled={busy === inv.id} aria-label={`Send again to ${inv.email}`} onClick={() => void resend(inv)}>Send again</Button>
                  <Button variant="ghost" size="sm" disabled={busy === inv.id} aria-label={`Cancel invitation to ${inv.email}`} onClick={() => void cancel(inv)}>Cancel</Button>
                </>
              }
            />
          );
        })}
      </List>
    </Section>
  );
}

function ConfirmDeactivate({ member, onClose, onDone }: { member: Member | null; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Deactivate {member?.name}?</DialogTitle>
          <DialogDescription>
            They’re signed out straight away and can’t sign in to this workspace. Their work stays where it is, and you
            can reactivate them later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              if (!member) return;
              setBusy(true);
              try {
                await unwrap(
                  client.POST('/api/v1/members/{membershipId}/deactivate', { params: { path: { membershipId: member.membershipId } } }),
                );
                toast(`${member.name} has been deactivated.`);
                onDone();
                onClose();
              } catch (e) {
                toast.error(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Deactivating…' : 'Deactivate'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemberActions({
  member,
  isOwner,
  onEdit,
  onDeactivate,
  onChanged,
}: {
  member: Member;
  isOwner: boolean;
  onEdit: () => void;
  onDeactivate: () => void;
  onChanged: () => void;
}) {
  const role = member.roles[0] ?? 'member';
  const ownerLocked = member.roles.includes('owner') && !isOwner;

  async function changeRole(next: string) {
    if (next === role) return;
    try {
      await unwrap(
        client.PUT('/api/v1/members/{membershipId}/role', {
          params: { path: { membershipId: member.membershipId } },
          body: { role: next as 'owner' | 'admin' | 'manager' | 'member' },
        }),
      );
      toast.success(`${member.name} is now ${roleLabels[next] ?? next}.`);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function reactivate() {
    try {
      await unwrap(client.POST('/api/v1/members/{membershipId}/reactivate', { params: { path: { membershipId: member.membershipId } } }));
      toast.success(`${member.name} can sign in again.`);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.name}`}>
          <Icon name="more_horiz" size={18} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>{member.name}</DropdownMenuLabel>
        {member.kind === 'member' && (
          <DropdownMenuItem onSelect={onEdit}>
            <Icon name="edit" size={18} /> Edit profile
          </DropdownMenuItem>
        )}
        {member.kind === 'member' && member.status === 'active' && !ownerLocked && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Icon name="shield_person" size={18} /> Change role
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-40">
              <DropdownMenuRadioGroup value={role} onValueChange={(v) => void changeRole(v)}>
                {(isOwner ? ['owner', 'admin', 'manager', 'member'] : ['admin', 'manager', 'member']).map((r) => (
                  <DropdownMenuRadioItem key={r} value={r}>
                    {roleLabels[r]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {!ownerLocked && (
          <>
            <DropdownMenuSeparator />
            {member.status === 'active' ? (
              <DropdownMenuItem variant="danger" onSelect={onDeactivate}>
                <Icon name="person_off" size={18} /> Deactivate
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => void reactivate()}>
                <Icon name="person_check" size={18} /> Reactivate
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Administration → Members: who's in the workspace and pending invitations. */
export function MembersAdmin() {
  const me = useMe();
  const mayInvite = can(me, 'members.invite');
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const invitations = useData(
    mayInvite ? 'invitations' : null,
    () => unwrap(client.GET('/api/v1/invitations')),
    sampleInvitations,
  );
  const mayManage = can(me, 'members.manage');
  const isOwner = me.roles.includes('owner');
  const departments = useData(mayManage ? 'departments' : null, () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const locations = useData(mayManage ? 'locations' : null, () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const create = useCreate();
  const [editing, setEditing] = useState<Member | null>(null);
  const [deactivating, setDeactivating] = useState<Member | null>(null);
  const pending = mayInvite ? (invitations.data ?? []) : [];
  const reloadInvitations = invitations.reload;
  useEffect(() => {
    if (create.invited > 0) void reloadInvitations();
  }, [create.invited, reloadInvitations]);

  return (
    <PageContainer>
      <PageHeader
        title="Members"
        description="People in this workspace and their access."
        actions={
          mayInvite && (
            <Button size="sm" onClick={create.invite}>
              <Icon name="person_add" size={16} /> Invite people
            </Button>
          )
        }
      />
      {members.error && (
        <p role="alert" className="text-sm text-destructive">
          {members.error}
        </p>
      )}

      <Card padding="none">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Access</TableHead>
              {mayManage && <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(members.data ?? []).map((m) => (
              <TableRow key={m.membershipId} className={m.status === 'deactivated' ? 'text-muted-foreground' : undefined}>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <PersonAvatar membershipId={m.membershipId} name={m.name} size="sm" />
                    <span className="font-medium text-foreground">{m.name}</span>
                    {m.membershipId === me.user.membershipId && <span className="text-muted-foreground">(you)</span>}
                  </span>
                </TableCell>
                <TableCell>{m.email}</TableCell>
                <TableCell>
                  {m.kind === 'guest' ? (
                    <Badge variant="neutral">Guest</Badge>
                  ) : (
                    m.roles.map((r) => (
                      <Badge key={r} variant={r === 'owner' ? 'default' : 'neutral'}>
                        {roleLabels[r] ?? r}
                      </Badge>
                    ))
                  )}
                  {m.status === 'deactivated' && (
                    <Badge variant="warning" className="ml-1">
                      Deactivated
                    </Badge>
                  )}
                </TableCell>
                {mayManage && (
                  <TableCell>
                    {m.membershipId !== me.user.membershipId && (
                      <MemberActions
                        member={m}
                        isOwner={isOwner}
                        onEdit={() => setEditing(m)}
                        onDeactivate={() => setDeactivating(m)}
                        onChanged={() => void members.reload()}
                      />
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {pending.length > 0 && <PendingInvitations invitations={pending} onChanged={() => void invitations.reload()} />}

      <EditProfileDialog
        member={editing}
        members={members.data ?? []}
        departments={departments.data ?? []}
        locations={locations.data ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => void members.reload()}
      />
      <ConfirmDeactivate member={deactivating} onClose={() => setDeactivating(null)} onDone={() => void members.reload()} />
    </PageContainer>
  );
}
