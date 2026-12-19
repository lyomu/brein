'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, Checkbox, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getSso, getTokens, makeToken, removeSso, revokeToken, saveSso } from '@/lib/sso';
import { useData } from '@/lib/use-data';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Single sign-on</h1></header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        {!c && <p className="text-muted-foreground">Only owners can see these settings.</p>}
        {c && (
          <section aria-label="Provider" className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">Identity provider (OpenID Connect)</h2>
            <p className="text-muted-foreground">Works with Okta, Microsoft Entra, Google and any provider that supports OpenID Connect. In the provider, register this address as the redirect: <code className="text-foreground">{c.redirectUri}</code></p>
            <div className="grid gap-2 md:grid-cols-3">
              <div><Label htmlFor="sso-issuer">Provider address (issuer)</Label><input id="sso-issuer" className={field} value={issuer} onChange={(e) => setIssuer(e.target.value)} /></div>
              <div><Label htmlFor="sso-client">Client id</Label><input id="sso-client" className={field} value={clientId} onChange={(e) => setClientId(e.target.value)} /></div>
              <div><Label htmlFor="sso-secret">Client secret {c.hasSecret ? '(leave empty to keep)' : ''}</Label><input id="sso-secret" type="password" autoComplete="off" className={field} value={secret} onChange={(e) => setSecret(e.target.value)} /></div>
            </div>
            <div className="flex items-center gap-2"><Checkbox id="sso-on" checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} /><Label htmlFor="sso-on">Switch single sign-on on</Label></div>
            <div className="flex items-center gap-2"><Checkbox id="sso-force" checked={enforced} onCheckedChange={(v) => setEnforced(v === true)} /><Label htmlFor="sso-force">Require it: turn off password sign-in for everyone except owners</Label></div>
            <div className="flex items-center gap-2"><Checkbox id="sso-new" checked={provision} onCheckedChange={(v) => setProvision(v === true)} /><Label htmlFor="sso-new">Create people automatically the first time they sign in</Label></div>
            <div><Label htmlFor="sso-domains">Email domains to trust (comma separated)</Label><input id="sso-domains" className={field} value={domains} onChange={(e) => setDomains(e.target.value)} /></div>
            <div className="flex gap-1">
              <Button size="sm" disabled={!issuer.trim() || !clientId.trim()} onClick={() => void run(() => saveSso({
                issuer, clientId, clientSecret: secret || undefined, allowedDomains: domains.split(',').map((d) => d.trim()).filter(Boolean),
                provisionNewPeople: provision, defaultRole: c.defaultRole || 'member', enabled, enforced }), 'Saved.')}>Save</Button>
              {c.hasSecret && <Button size="sm" variant="ghost" onClick={() => void run(removeSso, 'Single sign-on removed.')}>Remove</Button>}
            </div>
            <p className="text-muted-foreground">SAML is not supported yet. Owners can always sign in with a password, so a wrong setting cannot lock everyone out.</p>
          </section>
        )}
        {c && (
          <section aria-label="Provisioning" className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">Automatic provisioning (SCIM)</h2>
            <p className="text-muted-foreground">Lets your provider add, rename and switch off people. Give it this address: <code className="text-foreground">{c.scimBaseUrl}</code> and a token below. A token can do nothing except manage people.</p>
            <div className="flex items-end gap-2">
              <div className="grow"><Label htmlFor="scim-label">Token name</Label><input id="scim-label" className={field} value={label} onChange={(e) => setLabel(e.target.value)} /></div>
              <Button size="sm" disabled={!label.trim()} onClick={() => void run(async () => { const t = await makeToken(label); setFresh(t.token); setLabel(''); }, 'Token made.')}>Make token</Button>
            </div>
            {fresh && <p role="status" className="rounded-md border border-border p-2 text-foreground">Copy this token now, it is shown only once: <code>{fresh}</code></p>}
            <ul className="space-y-1">
              {list.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2">
                  <span className="text-foreground">{t.label} {t.revoked ? <Badge variant="neutral">revoked</Badge> : <span className="text-muted-foreground">last used {t.lastUsed ? new Date(t.lastUsed).toLocaleDateString() : 'never'}</span>}</span>
                  {!t.revoked && <Button size="sm" variant="ghost" onClick={() => void run(() => revokeToken(t.id), 'Token revoked.')} aria-label={`Revoke ${t.label}`}>Revoke</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
