'use client';

import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/lib/nav';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  CheckField,
  cn,
  Dropdown,
  Field,
  FormRow,
  Icon,
  Input,
  Page,
  Section,
  Switch,
  toast,
} from '@company-brain/design-system';

import { CopyField } from '@/components/integrations/integration-dialog';
import { getRoles, type RoleView } from '@/lib/access';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import {
  PRESETS,
  addCertificate,
  addDomain,
  getDomains,
  getSso,
  getSsoTest,
  getTokens,
  makeToken,
  removeCertificate,
  removeDomain,
  removeSso,
  revokeToken,
  saveSso,
  startSsoTest,
  verifyDomain,
  type GroupRole,
  type SsoConfig,
  type SsoPreset,
  type SsoTestResult,
} from '@/lib/sso';
import { useData } from '@/lib/use-data';

import { SsoSetupDialog } from './sso-setup-dialog';

const PRESET_ICON: Record<SsoPreset, string> = {
  okta: 'shield', entra: 'window', google: 'mail', onelogin: 'key', jumpcloud: 'cloud', keycloak: 'vpn_key', generic: 'hub',
};

/** Saves the connection as it is, with some settings changed. */
const keep = (c: SsoConfig, change: Partial<Parameters<typeof saveSso>[0]>) => saveSso({
  protocol: c.protocol, preset: c.preset, issuer: c.issuer, clientId: c.clientId || undefined,
  samlSsoUrl: c.protocol === 'saml' ? c.samlSsoUrl : undefined,
  allowedDomains: c.allowedDomains, provisionNewPeople: c.provisionNewPeople, defaultRole: c.defaultRole, groupRoles: c.groupRoles,
  enabled: c.enabled, enforced: c.enforced, ...change,
});

function TestOutcome({ id, onDone }: { id: string; onDone: () => void }) {
  const [r, setR] = useState<SsoTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getSsoTest(id).then((x) => { setR(x); onDone(); }, (e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per test
  }, [id]);
  if (error) return <p role="alert" className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">{error}</p>;
  if (!r) return null;
  return (
    <Card className={cn('space-y-1 p-4', r.ok ? 'border-success/40' : 'border-destructive/40')} role="status">
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Icon name={r.ok ? 'check_circle' : 'error'} size={18} className={r.ok ? 'text-success' : 'text-destructive'} />
        {r.ok ? 'The test sign-in worked' : 'The test sign-in failed'}
      </p>
      <p className="text-sm text-muted-foreground">{r.detail}</p>
      {r.ok && (
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 pt-1 text-xs">
          <dt className="text-muted-foreground">Email</dt><dd className="text-foreground">{r.email}</dd>
          <dt className="text-muted-foreground">Name</dt><dd className="text-foreground">{r.name || '–'}</dd>
          <dt className="text-muted-foreground">Groups</dt><dd className="text-foreground">{r.groups.length ? r.groups.join(', ') : 'None sent'}</dd>
        </dl>
      )}
    </Card>
  );
}

function Groups({ c, roles, onSaved }: { c: SsoConfig; roles: RoleView[]; onSaved: () => void }) {
  const [rows, setRows] = useState<GroupRole[]>(c.groupRoles);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(c.groupRoles), [c.groupRoles]);
  const options = roles.filter((r) => r.key !== 'owner').map((r) => ({ value: r.key, label: r.name }));
  const dirty = JSON.stringify(rows) !== JSON.stringify(c.groupRoles);
  const save = async () => {
    setBusy(true);
    try {
      await keep(c, { groupRoles: rows.filter((r) => r.group.trim()) });
      toast('Group mapping saved.');
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Groups to roles</p>
      <p className="text-xs text-muted-foreground">People in a group your provider sends get the role when they sign in. Roles are added, never taken away, and no group can make someone an owner.</p>
      {rows.map((r, i) => (
        <FormRow key={i}>
          <Input aria-label="Group name" placeholder="Group name, as the provider sends it" className="min-w-48 flex-1" value={r.group}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, group: e.target.value } : x)))} />
          <Dropdown aria-label="Role" className="w-48" value={r.role} options={options} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, role: v } : x)))} />
          <Button size="icon-sm" variant="ghost" aria-label="Remove this group" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon name="close" size={16} /></Button>
        </FormRow>
      ))}
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={() => setRows([...rows, { group: '', role: options[0]?.value ?? 'member' }])}><Icon name="add" size={16} /> Add a group</Button>
        {dirty && <Button size="sm" variant="secondary" loading={busy} onClick={() => void save()}>Save groups</Button>}
      </div>
    </div>
  );
}

/** Administration → Single sign-on (ADR 0033): connect a provider by SAML or OpenID Connect, test it, prove your domains, and give SCIM tokens. */
export function SsoPage() {
  const sso = useData('sso', () => getSso(), null);
  const tokens = useData('scim-tokens', () => getTokens(), []);
  const domains = useData('sso-domains', () => getDomains(), []);
  const [roles, setRoles] = useState<RoleView[]>([]);
  const [setup, setSetup] = useState<SsoPreset | null>(null);
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [newDomain, setNewDomain] = useState('');
  const [newCert, setNewCert] = useState('');
  const [testing, setTesting] = useState(false);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const testId = params.get('test');
  const c = sso.data;
  const list = Array.isArray(tokens.data) ? tokens.data : [];
  const ds = Array.isArray(domains.data) ? domains.data : [];
  const configured = !!c && (c.issuer !== '' || c.hasSecret);
  const preset = PRESETS.find((p) => p.key === c?.preset);

  useEffect(() => { getRoles().then(setRoles).catch(() => undefined); }, []);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast(done); void sso.reload(); void tokens.reload(); void domains.reload(); } catch (e) { toast.error(errorMessage(e)); }
  };

  const test = async () => {
    setTesting(true);
    try {
      window.location.assign((await startSsoTest()).url);
    } catch (e) {
      toast.error(errorMessage(e));
      setTesting(false);
    }
  };

  if (!c) return <Page title="Single sign-on"><p className="text-muted-foreground">Only owners can see these settings.</p></Page>;

  return (
    <Page title="Single sign-on" description="Let people sign in with your company’s identity provider. Owners can always use their password, so a wrong setting can’t lock everyone out.">
      <div className="max-w-4xl space-y-6">
        {testId && <TestOutcome id={testId} onDone={() => { void sso.reload(); router.replace(pathname); }} />}

        <Card className="p-4">
          <div role="status" aria-label="Single sign-on status" className="flex flex-wrap items-center gap-3">
            <span className={c.enabled ? 'size-2.5 rounded-full bg-success' : 'size-2.5 rounded-full bg-muted-foreground/50'} aria-hidden />
            <span className="font-medium text-foreground">{c.enabled ? 'Single sign-on is on' : configured ? 'Set up, but switched off' : 'Not set up'}</span>
            {configured && <Badge variant="neutral">{c.protocol === 'saml' ? 'SAML 2.0' : 'OpenID Connect'}</Badge>}
            {c.enabled && <Badge variant={c.enforced ? 'info' : 'neutral'}>{c.enforced ? 'Required for everyone but owners' : 'Optional: passwords still work'}</Badge>}
            <span className="text-sm text-muted-foreground">
              {configured ? `${preset?.name ?? 'Provider'} · ${c.testedAt ? `tested ${shortDate(c.testedAt)}` : 'not tested yet'}` : 'Choose your provider below'}
            </span>
          </div>
        </Card>

        {!configured && (
          <Section title="Choose your identity provider" description="Each one comes with the steps to follow in its console.">
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {PRESETS.map((p) => (
                <li key={p.key}>
                  <button type="button" onClick={() => setSetup(p.key)}
                    className="flex h-full w-full flex-col items-start gap-2 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Icon name={PRESET_ICON[p.key]} size={22} className="text-muted-foreground" />
                    <span className="text-sm font-medium text-foreground">{p.name}</span>
                    <span className="text-xs text-muted-foreground">{p.key === 'generic' ? 'Any SAML 2.0 or OpenID Connect provider' : p.protocol === 'saml' ? 'SAML 2.0 or OpenID Connect' : 'OpenID Connect or SAML 2.0'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {configured && (
          <Section title="Provider" actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => setSetup(c.preset as SsoPreset)}>Change</Button>
              <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Remove single sign-on? People go back to passwords.')) void run(removeSso, 'Single sign-on removed.'); }}>Remove</Button>
            </>
          }>
            <Card className="space-y-4 p-4">
              <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{c.protocol === 'saml' ? 'Entity id' : 'Issuer'}</dt><dd className="break-all text-foreground">{c.issuer}</dd>
                {c.protocol === 'saml' && <><dt className="text-muted-foreground">Sign-in address</dt><dd className="break-all text-foreground">{c.samlSsoUrl}</dd></>}
                {c.protocol === 'oidc' && <><dt className="text-muted-foreground">Client id</dt><dd className="break-all text-foreground">{c.clientId}</dd></>}
              </dl>

              {c.protocol === 'saml' && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">Signing certificates</p>
                  <ul className="divide-y divide-border rounded-md border border-border text-sm">
                    {c.samlCertificates.map((cert) => {
                      const soon = !cert.expired && new Date(cert.notAfter).getTime() - Date.now() < 30 * 86_400_000;
                      return (
                        <li key={cert.fingerprint} className="flex flex-wrap items-center gap-2 px-3 py-2">
                          <span className="min-w-0 flex-1 truncate text-foreground" title={cert.fingerprint}>{cert.subject}</span>
                          <Badge variant={cert.expired ? 'danger' : soon ? 'warning' : 'neutral'}>{cert.expired ? 'Expired' : `Until ${shortDate(cert.notAfter)}`}</Badge>
                          {c.samlCertificates.length > 1 && (
                            <Button size="sm" variant="ghost" onClick={() => void run(() => removeCertificate(cert.fingerprint), 'Certificate removed.')}>Remove</Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <FormRow>
                    <Input aria-label="New certificate" placeholder="Paste a new certificate to roll it in" className="min-w-64 flex-1 font-mono text-xs" value={newCert} onChange={(e) => setNewCert(e.target.value)} />
                    <Button size="sm" variant="secondary" disabled={!newCert.trim()} onClick={() => void run(async () => { await addCertificate(newCert); setNewCert(''); }, 'Certificate added. Both work until you remove the old one.')}>Add certificate</Button>
                  </FormRow>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Button size="sm" variant={c.testedAt ? 'secondary' : 'primary'} loading={testing} onClick={() => void test()}>
                  <Icon name="play_arrow" size={16} /> Test sign-in
                </Button>
                <span className="text-xs text-muted-foreground">Signs you in at the provider and shows what it sent, without changing anything here.</span>
              </div>
              <div className="space-y-3">
                <CheckField id="sso-on" label="Switch single sign-on on" hint={c.testedAt ? undefined : 'Run a test sign-in that works first.'}>
                  <Switch id="sso-on" checked={c.enabled} disabled={!c.testedAt}
                    onCheckedChange={(v) => void run(() => keep(c, { enabled: v, enforced: v && c.enforced }), v ? 'Single sign-on is on.' : 'Single sign-on is off.')} />
                </CheckField>
                <CheckField id="sso-force" label="Require it: turn off password sign-in for everyone except owners">
                  <Switch id="sso-force" checked={c.enforced} disabled={!c.enabled}
                    onCheckedChange={(v) => void run(() => keep(c, { enforced: v }), v ? 'Single sign-on is now required.' : 'Passwords work again.')} />
                </CheckField>
              </div>
            </Card>
          </Section>
        )}

        {configured && (
          <Section title="New people" description="Who can join by signing in, and with which role.">
            <Card className="space-y-4 p-4">
              <CheckField id="sso-new" label="Create people the first time they sign in, if their address is on a verified domain">
                <Checkbox id="sso-new" checked={c.provisionNewPeople}
                  onCheckedChange={(v) => void run(() => keep(c, { provisionNewPeople: v === true }), 'Saved.')} />
              </CheckField>
              <Field id="sso-role" label="Role for new people" className="w-64">
                <Dropdown id="sso-role" aria-label="Role for new people" value={c.defaultRole}
                  options={roles.filter((r) => r.key !== 'owner').map((r) => ({ value: r.key, label: r.name }))}
                  onChange={(v) => void run(() => keep(c, { defaultRole: v }), 'Saved.')} />
              </Field>
              <Groups c={c} roles={roles} onSaved={() => void sso.reload()} />
            </Card>
          </Section>
        )}

        <Section title="Verified domains" description="Prove you own your email domain with a DNS record. People signing in with an address on it are sent to this workspace’s sign-in, and it is trusted for creating people.">
          <Card className="space-y-3 p-4">
            {ds.length === 0 && <p className="text-sm text-muted-foreground">No domains yet.</p>}
            {ds.map((d) => (
              <div key={d.domain} className="space-y-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{d.domain}</span>
                  <Badge variant={d.verifiedAt ? 'success' : 'warning'}>{d.verifiedAt ? `Verified ${shortDate(d.verifiedAt)}` : 'Waiting for the DNS record'}</Badge>
                  <span className="flex-1" />
                  {!d.verifiedAt && <Button size="sm" variant="secondary" onClick={() => void run(() => verifyDomain(d.domain), `${d.domain} is verified.`)}>Check now</Button>}
                  <Button size="sm" variant="ghost" onClick={() => void run(() => removeDomain(d.domain), 'Domain removed.')}>Remove</Button>
                </div>
                {!d.verifiedAt && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <CopyField id={`dns-name-${d.domain}`} label="TXT record name" value={d.recordName} />
                    <CopyField id={`dns-value-${d.domain}`} label="TXT record value" value={d.recordValue} />
                  </div>
                )}
              </div>
            ))}
            <FormRow>
              <Input aria-label="Domain" placeholder="example.com" className="w-64" value={newDomain} onChange={(e) => setNewDomain(e.target.value)} />
              <Button size="sm" variant="secondary" disabled={!newDomain.trim()} onClick={() => void run(async () => { await addDomain(newDomain); setNewDomain(''); }, 'Domain added. Add the TXT record, then check it.')}>Add domain</Button>
            </FormRow>
          </Card>
        </Section>

        <Section title="Automatic provisioning (SCIM)" description="Lets your provider add, rename and switch off people. A token can do nothing except manage people.">
          <Card className="space-y-4 p-4">
            <CopyField id="scim-url" label="SCIM address" value={c.scimBaseUrl} />
            {list.length === 0 ? <p className="text-sm text-muted-foreground">No tokens yet.</p> : (
              <ul aria-label="SCIM tokens" className="divide-y divide-border rounded-md border border-border text-sm">
                {list.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="text-foreground">
                      {t.label}{' '}
                      {t.revoked ? <Badge variant="neutral">Revoked</Badge> : <span className="text-muted-foreground">· made {shortDate(t.createdAt)} · last used {t.lastUsed ? shortDate(t.lastUsed) : 'never'}</span>}
                    </span>
                    {!t.revoked && <Button size="sm" variant="ghost" onClick={() => void run(() => revokeToken(t.id), 'Token revoked.')} aria-label={`Revoke ${t.label}`}>Revoke</Button>}
                  </li>
                ))}
              </ul>
            )}
            <FormRow>
              <Field id="scim-label" label="Token name" className="min-w-48 flex-1"><Input id="scim-label" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
              <Button size="sm" disabled={!label.trim()} onClick={() => void run(async () => { const t = await makeToken(label); setFresh(t.token); setLabel(''); }, 'Token made.')}>Make token</Button>
            </FormRow>
            {fresh && <CopyField id="scim-fresh" label="New token (shown only once)" value={fresh} />}
          </Card>
        </Section>
      </div>

      {setup && <SsoSetupDialog config={c} preset={setup} onClose={() => setSetup(null)} onSaved={() => { setSetup(null); toast('Saved. Now run a test sign-in.'); void sso.reload(); }} />}
    </Page>
  );
}
