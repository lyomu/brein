'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  CheckField,
  Field,
  Heading,
  Input,
  Page,
  PasswordInput,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getSso, getTokens, makeToken, removeSso, revokeToken, saveSso } from '@/lib/sso';
import { useData } from '@/lib/use-data';


/** Administration → Single sign-on: connect an OpenID Connect provider, and issue SCIM tokens so it can add and remove people (ADR 0033). */
export function SsoPage() {
  const sso = useData('sso', () => getSso(), null);
  const tokens = useData('scim-tokens', () => getTokens(), []);
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [domains, setDomains] = useState('');
  const [provision, setProvision] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [enforced, setEnforced] = useState(false);
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const c = sso.data;
  const list = Array.isArray(tokens.data) ? tokens.data : [];
  useEffect(() => {
    if (!c) return;
    setIssuer(c.issuer); setClientId(c.clientId); setDomains(c.allowedDomains.join(', ')); setProvision(c.provisionNewPeople); setEnabled(c.enabled); setEnforced(c.enforced);
  }, [c]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast(done); void sso.reload(); void tokens.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <Page title="Single sign-on">
        {!c && <p className="text-muted-foreground">Only owners can see these settings.</p>}
        {c && (
          <Card>
            <div role="status" aria-label="Single sign-on status" className="flex flex-wrap items-center gap-3">
              <span className={c.enabled ? 'size-2.5 rounded-full bg-success' : 'size-2.5 rounded-full bg-muted-foreground/50'} aria-hidden />
              <span className="font-medium text-foreground">{c.enabled ? 'Single sign-on is on' : c.hasSecret ? 'Set up, but switched off' : 'Not set up'}</span>
              {c.enabled && <Badge variant={c.enforced ? 'info' : 'neutral'}>{c.enforced ? 'Required for everyone but owners' : 'Optional: passwords still work'}</Badge>}
              {c.provisionNewPeople && c.enabled && <Badge variant="neutral">Creates people on first sign-in</Badge>}
              <span className="text-sm text-muted-foreground">
                {c.issuer ? c.issuer : 'No provider yet'}
                {' · '}
                {list.filter((t) => !t.revoked).length} SCIM {list.filter((t) => !t.revoked).length === 1 ? 'token' : 'tokens'} in use
              </span>
            </div>
          </Card>
        )}
        {c && (
          <Card><section aria-label="Provider" className="space-y-5">
            <Heading size="section">Identity provider (OpenID Connect)</Heading>
            <p className="text-muted-foreground">Works with Okta, Microsoft Entra, Google and any provider that supports OpenID Connect. In the provider, register this address as the redirect: <code className="text-foreground">{c.redirectUri}</code></p>
            <div className="grid gap-4 md:grid-cols-3">
              <Field id="sso-issuer" label="Provider address (issuer)"><Input id="sso-issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} /></Field>
              <Field id="sso-client" label="Client id"><Input id="sso-client" value={clientId} onChange={(e) => setClientId(e.target.value)} /></Field>
              <Field id="sso-secret" label={<>Client secret {c.hasSecret ? '(leave empty to keep)' : ''}</>}><PasswordInput id="sso-secret" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>
            </div>
            <CheckField id="sso-on" label="Switch single sign-on on"><Checkbox id="sso-on" checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} /></CheckField>
            <CheckField id="sso-force" label="Require it: turn off password sign-in for everyone except owners"><Checkbox id="sso-force" checked={enforced} onCheckedChange={(v) => setEnforced(v === true)} /></CheckField>
            <CheckField id="sso-new" label="Create people automatically the first time they sign in"><Checkbox id="sso-new" checked={provision} onCheckedChange={(v) => setProvision(v === true)} /></CheckField>
            <Field id="sso-domains" label="Email domains to trust (comma separated)"><Input id="sso-domains" value={domains} onChange={(e) => setDomains(e.target.value)} /></Field>
            <div className="flex gap-1">
              <Button size="sm" disabled={!issuer.trim() || !clientId.trim()} onClick={() => void run(() => saveSso({
                issuer, clientId, clientSecret: secret || undefined, allowedDomains: domains.split(',').map((d) => d.trim()).filter(Boolean),
                provisionNewPeople: provision, defaultRole: c.defaultRole || 'member', enabled, enforced }), 'Saved.')}>Save</Button>
              {c.hasSecret && <Button size="sm" variant="ghost" onClick={() => void run(removeSso, 'Single sign-on removed.')}>Remove</Button>}
            </div>
            <p className="text-muted-foreground">SAML is not supported yet. Owners can always sign in with a password, so a wrong setting cannot lock everyone out.</p>
          </section></Card>
        )}
        {c && (
          <Card><section aria-label="Provisioning" className="space-y-5">
            <Heading size="section">Automatic provisioning (SCIM)</Heading>
            <p className="text-muted-foreground">Lets your provider add, rename and switch off people. Give it this address: <code className="text-foreground">{c.scimBaseUrl}</code> and a token below. A token can do nothing except manage people.</p>
            {list.length === 0 ? <p className="text-sm text-muted-foreground">No tokens yet.</p> : (
            <ul aria-label="SCIM tokens" className="divide-y divide-border rounded-md border border-border">
              {list.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-foreground">{t.label} {t.revoked ? <Badge variant="neutral">revoked</Badge> : <span className="text-muted-foreground">last used {t.lastUsed ? new Date(t.lastUsed).toLocaleDateString() : 'never'}</span>}</span>
                  {!t.revoked && <Button size="sm" variant="ghost" onClick={() => void run(() => revokeToken(t.id), 'Token revoked.')} aria-label={`Revoke ${t.label}`}>Revoke</Button>}
                </li>
              ))}
            </ul>
            )}
            <div className="flex items-end gap-4">
              <Field id="scim-label" label="Token name" className="grow"><Input id="scim-label" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
              <Button size="sm" disabled={!label.trim()} onClick={() => void run(async () => { const t = await makeToken(label); setFresh(t.token); setLabel(''); }, 'Token made.')}>Make token</Button>
            </div>
            {fresh && <p role="status" className="rounded-md border border-border p-2 text-foreground">Copy this token now, it is shown only once: <code>{fresh}</code></p>}
          </section></Card>
        )}
      </Page>
  );
}
