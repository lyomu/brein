'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Dropdown, Field, Icon, Input, List, ListRow, Page, PasswordInput, Section, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from '@company-brain/design-system';

import { PeoplePicker } from '@/components/people/people-picker';
import { plural, StatusBadge, usePeople } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import {
  addDomain,
  checkDomain,
  connectMailbox,
  disconnectMailbox,
  discoverServer,
  listDomains,
  listMailboxes,
  listMailboxMembers,
  mailHealth,
  removeDomain,
  setMailboxMembers,
  webhookUrls,
  type DnsRecord,
  type Mailbox,
  type MailboxConnect,
  type MailboxMember,
} from '@/lib/mail';
import { useData } from '@/lib/use-data';
import { apiUrl } from '@/lib/company';

/** A provider posts to the full address, with this company in its path (ADR 0052). */
const hookUrl = (path: string) => (typeof window === 'undefined' ? path : `${window.location.origin}${apiUrl(path)}`);

const STATUS: Record<DnsRecord['status'], string> = { ok: 'Correct', missing: 'Not found', wrong: 'Different value' };

/** Administration → Mail setup: sending domains and their DNS records, connected mailboxes and their health. */
type MailboxForm = {
  address: string; username: string; password: string; kind: string;
  imapHost: string; imapPort: string; imapTls: string; smtpHost: string; smtpPort: string; smtpTls: string; source: string;
};

const emptyMailbox: MailboxForm = {
  address: '', username: '', password: '', kind: 'personal',
  imapHost: '', imapPort: '993', imapTls: 'tls', smtpHost: '', smtpPort: '587', smtpTls: 'starttls', source: 'guess',
};

/** What the API's Mailboxes.Connect takes: the servers as one object, and a sign-in name only when it differs from the address. */
export function mailboxRequest(f: MailboxForm): MailboxConnect {
  const smtpHost = f.smtpHost.trim();
  return {
    address: f.address.trim(),
    kind: f.kind,
    username: f.username.trim() || null,
    password: f.password,
    server: {
      imapHost: f.imapHost.trim(), imapPort: Number(f.imapPort), imapTls: f.imapTls,
      smtpHost: smtpHost || null, smtpPort: smtpHost ? Number(f.smtpPort) : null, smtpTls: f.smtpTls, source: f.source,
    },
  };
}

export function MailAdminPage() {
  const domains = useData('mail-domains', () => listDomains(), []);
  const boxes = useData('mail-admin-boxes', () => listMailboxes(), []);
  const health = useData('mail-health', () => mailHealth(), null as import('@/lib/mail').MailHealthView | null);
  const hooks = useData('mail-webhooks', () => webhookUrls(), null as { postmark: string; ses: string } | null);
  const domainRows = Array.isArray(domains.data) ? domains.data : [];
  const boxRows = Array.isArray(boxes.data) ? boxes.data : [];
  const [domain, setDomain] = useState('');
  const [form, setForm] = useState(emptyMailbox);
  const [found, setFound] = useState('');
  const [sharing, setSharing] = useState<Mailbox | null>(null);

  async function run(p: Promise<unknown>, after?: () => void) {
    try {
      await p;
      after?.();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function discover() {
    try {
      const s = await discoverServer(form.address);
      setForm((f) => ({
        ...f, imapHost: s.imapHost, imapPort: String(s.imapPort), imapTls: s.imapTls, smtpHost: s.smtpHost ?? '', smtpPort: String(s.smtpPort ?? 587),
        smtpTls: s.smtpTls, source: s.source,
      }));
      setFound(`Found settings (${s.source}).`);
    } catch (err) {
      setFound('');
      toast(errorMessage(err));
    }
  }

  return (
    <Page title="Mail setup" description="Where your workspace sends from, which mailboxes are connected, and whether mail is flowing.">
      {health.data && 'mailboxes' in health.data && <HealthSection h={health.data} />}

      <Section title="Sending domains" description="Add the domain your people send from. Then add the records below at your domain provider. Your existing mail keeps working.">
        <form className="flex items-end gap-4" onSubmit={(e) => { e.preventDefault(); void run(addDomain(domain), () => { setDomain(''); void domains.reload(); }); }}>
          <Field id="mail-domain" label="Domain" className="w-64"><Input id="mail-domain" required placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} /></Field>
          <Button size="sm" type="submit">Add domain</Button>
        </form>
        {domainRows.map((d) => (
          <div key={d.id} className="space-y-3 rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-foreground">{d.domain}</span>
              <StatusBadge status={d.status === 'verified' ? 'done' : d.status === 'broken' ? 'overdue' : 'pending'} label={d.status === 'verified' ? 'Verified' : d.status === 'broken' ? 'A record broke' : 'Waiting for records'} />
              <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void run(checkDomain(d.id), () => void domains.reload())}>Check now</Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${d.domain}`} onClick={() => void run(removeDomain(d.id), () => void domains.reload())}>Remove</Button>
            </div>
            <Table stack aria-label={`DNS records for ${d.domain}`}>
              <TableHeader><TableRow><TableHead scope="col">Type</TableHead><TableHead scope="col">Host</TableHead><TableHead scope="col">Value</TableHead><TableHead scope="col">State</TableHead></TableRow></TableHeader>
              <TableBody>
                {d.records.map((r, i) => (
                  <TableRow key={`${r.type}-${r.host}-${i}`} className="align-top">
                    <TableCell>{r.type}</TableCell>
                    <TableCell className="whitespace-normal break-all">{r.host}</TableCell>
                    <TableCell className="whitespace-normal break-all">{r.value}<span className="block text-xs text-muted-foreground">{r.purpose}{r.required ? '' : ' (optional)'}</span></TableCell>
                    <TableCell><StatusBadge status={r.status === 'ok' ? 'done' : 'pending'} label={STATUS[r.status]} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}
      </Section>

      <Section title="Mailboxes" description="A personal mailbox is seen only by its owner. A shared inbox is seen by the people you choose.">
        {boxRows.length === 0 && <p className="text-sm text-muted-foreground">No mailbox connected.</p>}
        {boxRows.length > 0 && (
          <List>
            {boxRows.map((b) => (
              <ListRow
                key={b.id}
                title={b.address}
                detail={[b.kind === 'shared' ? `Shared · ${plural(b.memberCount, 'member')}` : 'Personal', boxHealth(health.data, b.id)].filter(Boolean).join(' · ')}
                meta={<StatusBadge status={b.health === 'ok' ? 'done' : b.health === 'new' ? 'new' : 'overdue'} label={b.health === 'ok' ? 'Healthy' : b.health === 'new' ? 'Not synced yet' : `Needs attention: ${b.healthDetail}`} />}
                actions={b.canManage && (
                  <>
                    {b.kind === 'shared' && <Button size="sm" variant="outline" aria-label={`Members of ${b.address}`} onClick={() => setSharing(b)}>Members</Button>}
                    <Button size="sm" variant="ghost" aria-label={`Disconnect ${b.address}`} onClick={() => void run(disconnectMailbox(b.id), () => void boxes.reload())}>Disconnect</Button>
                  </>
                )}
              />
            ))}
          </List>
        )}
      </Section>

      <Section title="Connect a mailbox">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(connectMailbox(mailboxRequest(form)), () => { setForm({ ...form, password: '' }); void boxes.reload(); toast('Mailbox connected.'); });
          }}
        >
          <Field id="mb-address" label="Email address"><Input id="mb-address" type="email" required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field id="mb-username" label="Sign-in name (optional)" hint="Only if the mailbox signs in with a name that isn’t its email address.">
            <Input id="mb-username" autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </Field>
          <Field id="mb-password" label="Password or app password"><PasswordInput id="mb-password" required autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field id="mb-kind" label="Kind">
            <Dropdown id="mb-kind" value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={[{ value: 'personal', label: 'Personal (only the owner sees it)' }, { value: 'shared', label: 'Shared inbox' }]} />
          </Field>
          <div className="flex items-end gap-2"><Button size="sm" type="button" variant="secondary" disabled={!form.address} onClick={() => void discover()}>Find settings</Button>{found && <span role="status" className="text-xs text-muted-foreground">{found}</span>}</div>
          <Field id="mb-imap" label="Incoming server"><Input id="mb-imap" required value={form.imapHost} onChange={(e) => setForm({ ...form, imapHost: e.target.value })} /></Field>
          <Field id="mb-imap-port" label="Incoming port"><Input id="mb-imap-port" required value={form.imapPort} onChange={(e) => setForm({ ...form, imapPort: e.target.value })} /></Field>
          <Field id="mb-smtp" label="Outgoing server"><Input id="mb-smtp" value={form.smtpHost} onChange={(e) => setForm({ ...form, smtpHost: e.target.value })} /></Field>
          <Field id="mb-smtp-port" label="Outgoing port"><Input id="mb-smtp-port" value={form.smtpPort} onChange={(e) => setForm({ ...form, smtpPort: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Button size="sm" type="submit">Connect mailbox</Button></div>
        </form>
      </Section>

      {hooks.data && 'postmark' in hooks.data && (
        <Section title="Bounce webhooks" description="Give these addresses to your sending provider so bounces and complaints reach Brain.">
          <p className="break-all text-sm text-body">Postmark: {hookUrl(hooks.data.postmark)}</p>
          <p className="break-all text-sm text-body">Amazon SES: {hookUrl(hooks.data.ses)}</p>
        </Section>
      )}
      <Dialog open={!!sharing} onOpenChange={(o) => { if (!o) setSharing(null); }}>
        <DialogContent size="sm">{sharing && <MailboxMembers box={sharing} onClose={() => setSharing(null)} onSaved={() => void boxes.reload()} />}</DialogContent>
      </Dialog>
    </Page>
  );
}

/** Who can read and answer a shared inbox. */
function MailboxMembers({ box, onClose, onSaved }: { box: Mailbox; onClose: () => void; onSaved: () => void }) {
  const members = useData(`mailbox-members-${box.id}`, () => listMailboxMembers(box.id), [] as MailboxMember[]);
  const { all } = usePeople();
  const [changed, setChanged] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const current = Array.isArray(members.data) ? members.data : [];
  const picked = changed ?? current.map((m) => m.membershipId);
  // someone who has since left stays listed, so saving never drops them unseen
  const people = [...all, ...current.filter((m) => !all.some((p) => p.membershipId === m.membershipId))];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await setMailboxMembers(box.id, picked);
      toast('Members saved.');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-label="Members" className="space-y-5">
      <DialogHeader>
        <DialogTitle>Who uses this inbox</DialogTitle>
        <DialogDescription>They can read and answer everything sent to {box.address}.</DialogDescription>
      </DialogHeader>
      {members.error && <p role="alert" className="text-sm text-destructive">{members.error}</p>}
      {members.data && <PeoplePicker people={people} picked={picked} onChange={setChanged} />}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy || !changed}>Save</Button>
      </DialogFooter>
    </form>
  );
}

function ago(seconds: number | null) {
  if (seconds === null) return 'never';
  if (seconds < 90) return 'just now';
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

/** Is mail flowing? Sync, live connections, sending, bounces and virus scanning at a glance. */
function HealthSection({ h }: { h: import('@/lib/mail').MailHealthView }) {
  const notes: string[] = [];
  if (h.brainDomainIsPlaceholder) notes.push("Brain's own mail domain is not set yet, so the DNS records below use a placeholder and will not work.");
  if (!h.scannerConfigured) notes.push('Virus scanning is not set up, so attachment downloads are off.');
  if (!h.fileStoreEnabled) notes.push('No file store is set up, so attachments are not kept.');
  if (!h.liveUpdatesEnabled) notes.push('Live updates are off; new mail arrives on the one-minute check.');
  if (h.domainsBroken > 0) notes.push(`${h.domainsBroken} sending domain${h.domainsBroken === 1 ? ' has' : 's have'} a broken DNS record.`);
  return (
    <Section title="Mail health">
      {notes.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning-subtle px-3 py-2 text-warning-subtle-foreground">
          <Icon name="warning" className="mt-0.5 size-4 shrink-0" aria-hidden />
          <ul className="space-y-1">
            {notes.map((n) => <li key={n} className="text-sm">{n}</li>)}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {h.suppressedAddresses} address{h.suppressedAddresses === 1 ? '' : 'es'} blocked after bounces ({h.bouncesLastWeek} in the last week).
        {h.oldestQueuedSeconds !== null && ` Oldest message waiting to send: ${ago(h.oldestQueuedSeconds).replace(' ago', '')}.`}
      </p>
      {notes.length === 0 && <p className="text-sm text-foreground">Mail is set up and flowing.</p>}
      {h.mailboxes.length > 0 && <p className="text-xs text-muted-foreground">Each mailbox's sync, sending and attachments are shown under Mailboxes below.</p>}
    </Section>
  );
}

/** One line of a mailbox's health for its row in Mailboxes: last sync, live, sending and attachments. */
function boxHealth(h: import('@/lib/mail').MailHealthView | null | undefined, id: string): string {
  const m = h && 'mailboxes' in h ? h.mailboxes.find((x) => x.id === id) : undefined;
  if (!m) return '';
  const parts = [`last sync ${ago(m.lagSeconds)}`, m.live ? 'live' : 'checked each minute', `24 h: ${m.sentLastDay} sent, ${m.queued} waiting, ${m.failedLastDay} failed`];
  if (m.attachmentsWaiting || m.attachmentsBlocked) parts.push(`attachments: ${m.attachmentsWaiting} waiting for scan, ${m.attachmentsBlocked} blocked`);
  if (m.behind) parts.push('behind');
  return parts.join(' · ');
}
