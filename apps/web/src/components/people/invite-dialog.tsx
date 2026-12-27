'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormRow,
  FormStack,
  Icon,
  Input,
  List,
  ListRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { asPickable, PersonSelect } from '@/components/people/people-picker';
import { FormError } from '@/components/auth/auth-card';
import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleDepartments, sampleLocations, sampleMembers, sampleTeams } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

type Result = { email: string } & ({ link: string; mailed: boolean } | { error: string });

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Addresses typed or pasted with commas, semicolons, spaces or new lines between them, each once. */
export const parseEmails = (text: string) => [...new Map(text.split(/[\s,;]+/).filter(Boolean).map((e) => [e.toLowerCase(), e])).values()];

export const copyLink = (link: string) => void navigator.clipboard.writeText(link).then(() => toast('Link copied.'), () => toast.error('The link could not be copied.'));

/** Invites one or more people, with the same access and, if you like, the same place in the company. */
export function InviteDialog({ onClose, onInvited }: { onClose: () => void; onInvited: () => void }) {
  const me = useMe();
  const mayPlace = can(me, 'members.manage');
  const [emails, setEmails] = useState('');
  const [access, setAccess] = useState('member');
  const [placing, setPlacing] = useState(false);
  const [job, setJob] = useState({ jobTitle: '', departmentId: '', teamId: '', managerId: '', locationId: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const departments = useData(placing ? 'departments' : null, () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const teams = useData(placing ? 'teams' : null, () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  const members = useData(placing ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const locations = useData(placing ? 'locations' : null, () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const list = parseEmails(emails);
  const guest = access === 'guest';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const bad = list.filter((x) => !EMAIL.test(x));
    if (bad.length > 0) return setError(`Check ${bad.length === 1 ? 'this address' : 'these addresses'}: ${bad.join(', ')}`);
    setBusy(true);
    setError(null);
    const place = { jobTitle: job.jobTitle.trim() || null, departmentId: job.departmentId || null, teamId: job.teamId || null, managerId: job.managerId || null, locationId: job.locationId || null };
    const done: Result[] = [];
    // One at a time, so one bad address doesn't stop the rest and each gets its own answer.
    for (const email of list) {
      try {
        const body = guest ? { email, kind: 'guest' as const } : { email, kind: 'member' as const, role: access, ...(placing ? { job: place } : {}) };
        const r = await unwrap(client.POST('/api/v1/invitations', { body }));
        done.push({ email, link: r.link, mailed: r.mailed });
      } catch (err) {
        done.push({ email, error: errorMessage(err) });
      }
    }
    setBusy(false);
    if (done.some((r) => 'link' in r)) onInvited();
    if (done.every((r) => 'link' in r && r.mailed)) {
      toast.success(done.length === 1 ? `Invitation sent to ${done[0]!.email}.` : `${done.length} invitations sent.`);
      onClose();
    } else setResults(done);
  }

  const failed = results?.filter((r) => 'error' in r) ?? [];
  const set = (patch: Partial<typeof job>) => setJob((j) => ({ ...j, ...patch }));
  const option = (items: { id: string; name: string }[] | null) => (items ?? []).map((i) => ({ value: i.id, label: i.name }));
  const teamChoices = (teams.data ?? []).filter((t) => !job.departmentId || t.departmentId === job.departmentId);
  const managers = (members.data ?? []).filter((m) => m.kind === 'member' && m.status === 'active');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Invite people</DialogTitle>
          <DialogDescription>
            {results ? 'Where an email could not be sent, share the link yourself.' : 'They’ll get an email with a link that works for 7 days.'}
          </DialogDescription>
        </DialogHeader>
        {results ? (
          <div className="space-y-5">
            <List aria-label="Invitations">
              {results.map((r) => (
                <ListRow
                  key={r.email}
                  title={r.email}
                  detail={'error' in r ? <span className="whitespace-normal text-destructive">{r.error}</span> : r.mailed ? 'Email sent' : 'Invited, but the email could not be sent'}
                  meta={'error' in r ? <Badge variant="danger">Not invited</Badge> : undefined}
                  actions={'link' in r && !r.mailed && <Button size="sm" variant="secondary" aria-label={`Copy link for ${r.email}`} onClick={() => copyLink(r.link)}>Copy link</Button>}
                />
              ))}
            </List>
            <DialogFooter>
              {failed.length > 0 && <Button variant="secondary" onClick={() => { setEmails(failed.map((r) => r.email).join('\n')); setResults(null); }}>Try those again</Button>}
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit}>
            <FormStack>
              <Field id="invite-emails" label="Email addresses" hint="Separate several with commas or new lines.">
                <Textarea id="invite-emails" required autoFocus rows={3} aria-describedby="invite-emails-hint" value={emails} onChange={(e) => setEmails(e.target.value)} />
              </Field>
              <Field id="invite-access" label="Access" hint="Guests only see what’s shared with them.">
                <Dropdown
                  id="invite-access"
                  value={access}
                  onChange={setAccess}
                  options={[
                    { value: 'member', label: 'Member' },
                    { value: 'manager', label: 'Manager' },
                    { value: 'admin', label: 'Admin' },
                    ...(can(me, 'roles.manage') ? [{ value: 'owner', label: 'Owner' }] : []),
                    { value: 'guest', label: 'Guest' },
                  ]}
                />
              </Field>
              {mayPlace && !guest && !placing && (
                <div><Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setPlacing(true)}><Icon name="add" size={16} /> Add job details</Button></div>
              )}
              {placing && !guest && (
                <>
                  <p className="text-xs text-muted-foreground">Added to their profile when they join.{list.length > 1 && ' The same for everyone in this list.'}</p>
                  <Field id="invite-title" label="Job title">
                    <Input id="invite-title" maxLength={120} value={job.jobTitle} onChange={(e) => set({ jobTitle: e.target.value })} />
                  </Field>
                  <FormRow>
                    <Field id="invite-department" label="Department">
                      <Dropdown id="invite-department" value={job.departmentId} onChange={(v) => set({ departmentId: v, teamId: '' })} options={[{ value: '', label: 'No department' }, ...option(departments.data)]} />
                    </Field>
                    <Field id="invite-team" label="Team">
                      <Dropdown id="invite-team" value={job.teamId} onChange={(v) => set({ teamId: v })} options={[{ value: '', label: 'No team' }, ...option(teamChoices)]} />
                    </Field>
                  </FormRow>
                  <FormRow>
                    <Field id="invite-manager" label="Manager">
                      <PersonSelect id="invite-manager" value={job.managerId} onChange={(v) => set({ managerId: v })} people={asPickable(managers)} noneLabel="No manager" />
                    </Field>
                    <Field id="invite-location" label="Location">
                      <Dropdown id="invite-location" value={job.locationId} onChange={(v) => set({ locationId: v })} options={[{ value: '', label: 'No location' }, ...option(locations.data)]} />
                    </Field>
                  </FormRow>
                </>
              )}
              <FormError message={error} />
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
                <Button type="submit" disabled={busy || list.length === 0}>{busy ? 'Sending…' : list.length > 1 ? `Send ${list.length} invitations` : 'Send invitation'}</Button>
              </DialogFooter>
            </FormStack>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
