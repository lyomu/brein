'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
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
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@company-brain/design-system';

import { Field, FormError } from '@/components/auth/auth-card';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap, type Member } from '@/lib/api';
import { sampleDepartments, sampleInvitations, sampleLocations, sampleMembers } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';
import { EditProfileDialog } from './profile-dialog';

const roleLabels: Record<string, string> = { owner: 'Owner', admin: 'Admin', manager: 'Manager', member: 'Member' };

function InviteDialog({ open, onOpenChange, onInvited, canInviteOwner }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onInvited: () => void;
  canInviteOwner: boolean;
}) {
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState('member');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  function close(o: boolean) {
    onOpenChange(o);
    if (!o) {
      setEmail('');
      setAccess('member');
      setError(null);
      setLink(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>They’ll get an email with a link that works for 7 days.</DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-3">
            <p className="text-sm text-body">Invitation created. If the email doesn’t arrive, share this link with them directly:</p>
            <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
            <DialogFooter>
              <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => toast('Link copied.'))}>
                Copy link
              </Button>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                const body =
                  access === 'guest' ? { email, kind: 'guest' as const } : { email, kind: 'member' as const, role: access };
                const r = await unwrap(client.POST('/api/v1/invitations', { body }));
                onInvited();
                if (r.mailed) {
                  toast.success(`Invitation sent to ${email}.`);
                  close(false);
                } else setLink(r.link);
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field id="invite-email" label="Email">
              <Input id="invite-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field id="invite-access" label="Access" hint="Guests only see what’s shared with them.">
              <Select value={access} onValueChange={setAccess}>
                <SelectTrigger id="invite-access" aria-describedby="invite-access-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  {canInviteOwner && <SelectItem value="owner">Owner</SelectItem>}
                  <SelectItem value="guest">Guest</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send invitation'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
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
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [deactivating, setDeactivating] = useState<Member | null>(null);
  const pending = mayInvite ? (invitations.data ?? []) : [];

  return (
    <PageContainer>
      <PageHeader
        title="Members"
        description="People in this workspace and their access."
        actions={
          mayInvite && (
            <Button onClick={() => setInviting(true)}>
              <Icon name="person_add" size={18} /> Invite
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

      {mayInvite && pending.length > 0 && (
        <Card padding="none">
          <CardHeader className="px-5 pt-5">
            <h2 className="font-display text-sm font-semibold text-foreground">Pending invitations</h2>
            <CardDescription>Links expire 7 days after they’re sent.</CardDescription>
          </CardHeader>
          <ul className="divide-y divide-border">
            {pending.map((inv) => (
              <li key={inv.id} className="flex items-center gap-3 px-5 py-3">
                <Icon name="mail" size={18} className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{inv.email}</span>
                <Badge variant="neutral">{inv.kind === 'guest' ? 'Guest' : (roleLabels[inv.roleKey ?? 'member'] ?? inv.roleKey)}</Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    try {
                      await unwrap(client.DELETE('/api/v1/invitations/{id}', { params: { path: { id: inv.id } } }));
                      toast(`Invitation to ${inv.email} revoked.`);
                      void invitations.reload();
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <EditProfileDialog
        member={editing}
        members={members.data ?? []}
        departments={departments.data ?? []}
        locations={locations.data ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => void members.reload()}
      />
      <ConfirmDeactivate member={deactivating} onClose={() => setDeactivating(null)} onDone={() => void members.reload()} />
      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        canInviteOwner={can(me, 'roles.manage')}
        onInvited={() => {
          void members.reload();
          void invitations.reload();
        }}
      />
    </PageContainer>
  );
}
