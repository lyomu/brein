'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  addDomain,
  checkDomain,
  connectMailbox,
  disconnectMailbox,
  discoverServer,
  listDomains,
  listMailboxes,
  removeDomain,
  webhookUrls,
  type DnsRecord,
} from '@/lib/mail';
import { useData } from '@/lib/use-data';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const STATUS: Record<DnsRecord['status'], string> = { ok: 'Correct', missing: 'Not found', wrong: 'Different value' };

/** Administration → Mail setup: sending domains and their DNS records, connected mailboxes and their health. */
export function MailAdminPage() {
  const domains = useData('mail-domains', () => listDomains(), []);
  const boxes = useData('mail-admin-boxes', () => listMailboxes(), []);
  const hooks = useData('mail-webhooks', () => webhookUrls(), null as { postmark: string; ses: string } | null);
  const domainRows = Array.isArray(domains.data) ? domains.data : [];
  const boxRows = Array.isArray(boxes.data) ? boxes.data : [];
  const [domain, setDomain] = useState('');
  const [form, setForm] = useState({ address: '', password: '', kind: 'personal', imapHost: '', imapPort: '993', smtpHost: '', smtpPort: '587' });
  const [found, setFound] = useState('');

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
      setForm((f) => ({ ...f, imapHost: s.imapHost, imapPort: String(s.imapPort), smtpHost: s.smtpHost ?? '', smtpPort: String(s.smtpPort ?? 587) }));
      setFound(`Found settings (${s.source}).`);
    } catch (err) {
      setFound('');
      toast(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <h1 className="text-sm font-semibold text-foreground">Mail setup</h1>

      <section aria-labelledby="mail-domains" className="space-y-3">
        <h2 id="mail-domains" className="text-xs text-foreground">Sending domains</h2>
        <p className="text-xs text-muted-foreground">Add the domain your people send from. Then add the records below at your domain provider. Your existing mail keeps working.</p>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(addDomain(domain), () => { setDomain(''); void domains.reload(); }); }}>
          <div className="w-64"><Label htmlFor="mail-domain">Domain</Label><Input id="mail-domain" required placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} /></div>
          <Button size="sm" type="submit">Add domain</Button>
        </form>
        {domainRows.map((d) => (
          <div key={d.id} className="rounded border border-border p-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-foreground">{d.domain}</span>
              <span role="status" className="text-muted-foreground">{d.status === 'verified' ? 'Verified' : d.status === 'broken' ? 'A record broke' : 'Waiting for records'}</span>
              <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void run(checkDomain(d.id), () => void domains.reload())}>Check now</Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${d.domain}`} onClick={() => void run(removeDomain(d.id), () => void domains.reload())}>Remove</Button>
            </div>
            <table className="mt-2 w-full text-left text-xs">
              <caption className="sr-only">DNS records for {d.domain}</caption>
              <thead><tr className="text-muted-foreground"><th scope="col" className="py-1 pr-2">Type</th><th scope="col" className="pr-2">Host</th><th scope="col" className="pr-2">Value</th><th scope="col">State</th></tr></thead>
              <tbody>
                {d.records.map((r, i) => (
                  <tr key={`${r.type}-${r.host}-${i}`} className="border-t border-border align-top">
                    <td className="py-1 pr-2 text-foreground">{r.type}</td>
                    <td className="break-all pr-2 text-body">{r.host}</td>
                    <td className="break-all pr-2 text-body">{r.value}<span className="block text-muted-foreground">{r.purpose}{r.required ? '' : ' (optional)'}</span></td>
                    <td className="text-foreground">{STATUS[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      <section aria-labelledby="mail-boxes" className="space-y-3">
        <h2 id="mail-boxes" className="text-xs text-foreground">Mailboxes</h2>
        <ul className="space-y-1">
          {boxRows.map((b) => (
            <li key={b.id} className="flex items-center gap-2 rounded border border-border px-3 py-2 text-xs">
              <span className="text-foreground">{b.address}</span>
              <span className="text-muted-foreground">{b.kind === 'shared' ? `Shared · ${b.memberCount} members` : 'Personal'}</span>
              <span role="status" className={b.health === 'needs_attention' ? 'text-destructive' : 'text-muted-foreground'}>{b.health === 'ok' ? 'Healthy' : b.health === 'new' ? 'Not synced yet' : `Needs attention: ${b.healthDetail}`}</span>
              {b.canManage && <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Disconnect ${b.address}`} onClick={() => void run(disconnectMailbox(b.id), () => void boxes.reload())}>Disconnect</Button>}
            </li>
          ))}
          {boxRows.length === 0 && <li className="text-xs text-muted-foreground">No mailbox connected.</li>}
        </ul>
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(connectMailbox({ address: form.address, password: form.password, kind: form.kind, imapHost: form.imapHost, imapPort: Number(form.imapPort), smtpHost: form.smtpHost || null, smtpPort: Number(form.smtpPort) }), () => { setForm({ ...form, password: '' }); void boxes.reload(); toast('Mailbox connected.'); });
          }}
        >
          <div><Label htmlFor="mb-address">Email address</Label><Input id="mb-address" type="email" required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div><Label htmlFor="mb-password">Password or app password</Label><Input id="mb-password" type="password" required autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
          <div><Label htmlFor="mb-kind">Kind</Label>
            <select id="mb-kind" className={field} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="personal">Personal (only the owner sees it)</option>
              <option value="shared">Shared inbox</option>
            </select>
          </div>
          <div className="flex items-end gap-2"><Button size="sm" type="button" variant="secondary" disabled={!form.address} onClick={() => void discover()}>Find settings</Button>{found && <span role="status" className="text-xs text-muted-foreground">{found}</span>}</div>
          <div><Label htmlFor="mb-imap">Incoming server</Label><Input id="mb-imap" required value={form.imapHost} onChange={(e) => setForm({ ...form, imapHost: e.target.value })} /></div>
          <div><Label htmlFor="mb-imap-port">Incoming port</Label><Input id="mb-imap-port" required value={form.imapPort} onChange={(e) => setForm({ ...form, imapPort: e.target.value })} /></div>
          <div><Label htmlFor="mb-smtp">Outgoing server</Label><Input id="mb-smtp" value={form.smtpHost} onChange={(e) => setForm({ ...form, smtpHost: e.target.value })} /></div>
          <div><Label htmlFor="mb-smtp-port">Outgoing port</Label><Input id="mb-smtp-port" value={form.smtpPort} onChange={(e) => setForm({ ...form, smtpPort: e.target.value })} /></div>
          <div className="sm:col-span-2"><Button size="sm" type="submit">Connect mailbox</Button></div>
        </form>
      </section>

      {hooks.data && 'postmark' in hooks.data && (
        <section aria-labelledby="mail-hooks" className="space-y-1">
          <h2 id="mail-hooks" className="text-xs text-foreground">Bounce webhooks</h2>
          <p className="text-xs text-muted-foreground">Give these addresses to your sending provider so bounces and complaints reach Brain.</p>
          <p className="break-all text-xs text-body">Postmark: {hooks.data.postmark}</p>
          <p className="break-all text-xs text-body">Amazon SES: {hooks.data.ses}</p>
        </section>
      )}
    </div>
  );
}
