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
import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleInvitations, sampleMembers } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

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
  const [inviting, setInviting] = useState(false);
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
            </TableRow>
          </TableHeader>
          <TableBody>
            {(members.data ?? []).map((m) => (
              <TableRow key={m.membershipId}>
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
                </TableCell>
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
