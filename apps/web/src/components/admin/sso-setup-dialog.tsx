'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PasswordInput,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { CopyField } from '@/components/integrations/integration-dialog';
import { ApiError, errorMessage } from '@/lib/api';
import { PRESETS, saveSso, type SsoConfig, type SsoPreset, type SsoProtocol } from '@/lib/sso';

type SamlSource = 'url' | 'xml' | 'manual';

/**
 * Connecting a provider, step by step: what to set up in the provider's console (with our addresses to copy), then its
 * details. A new or changed provider is saved switched off; the owner runs a test sign-in before switching it on.
 */
export function SsoSetupDialog({ config, preset, onClose, onSaved }: {
  config: SsoConfig;
  preset: SsoPreset;
  onClose: () => void;
  onSaved: (c: SsoConfig) => void;
}) {
  const p = PRESETS.find((x) => x.key === preset) ?? PRESETS[PRESETS.length - 1]!;
  const editing = config.preset === preset && (config.issuer !== '' || config.hasSecret);
  const [protocol, setProtocol] = useState<SsoProtocol>(editing ? (config.protocol as SsoProtocol) : p.protocol);
  const [source, setSource] = useState<SamlSource>(editing && config.protocol === 'saml' && !config.metadataUrl ? 'manual' : 'url');
  const [metadataUrl, setMetadataUrl] = useState(config.metadataUrl ?? '');
  const [metadataXml, setMetadataXml] = useState('');
  const [entityId, setEntityId] = useState(editing && config.protocol === 'saml' ? config.issuer : '');
  const [ssoUrl, setSsoUrl] = useState(editing ? config.samlSsoUrl : '');
  const [certificate, setCertificate] = useState('');
  const [issuer, setIssuer] = useState(editing && config.protocol === 'oidc' ? config.issuer : '');
  const [clientId, setClientId] = useState(editing ? config.clientId : '');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const keepCerts = editing && config.protocol === 'saml' && config.samlCertificates.length > 0;
  const ready = protocol === 'oidc'
    ? issuer.trim() !== '' && clientId.trim() !== '' && (secret !== '' || (editing && config.hasSecret))
    : source === 'url' ? metadataUrl.trim().startsWith('https://')
      : source === 'xml' ? metadataXml.trim() !== ''
        : entityId.trim() !== '' && ssoUrl.trim().startsWith('https://') && (certificate.trim() !== '' || keepCerts);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const change = {
        protocol,
        preset,
        issuer: protocol === 'oidc' ? issuer.trim() : source === 'manual' ? entityId.trim() : undefined,
        clientId: protocol === 'oidc' ? clientId.trim() : undefined,
        clientSecret: protocol === 'oidc' && secret ? secret : undefined,
        samlMetadataUrl: protocol === 'saml' && source === 'url' ? metadataUrl.trim() : undefined,
        samlMetadataXml: protocol === 'saml' && source === 'xml' ? metadataXml : undefined,
        samlSsoUrl: protocol === 'saml' && source === 'manual' ? ssoUrl.trim() : undefined,
        samlCertificate: protocol === 'saml' && source === 'manual' && certificate.trim() ? certificate : undefined,
        allowedDomains: config.allowedDomains,
        provisionNewPeople: config.provisionNewPeople,
        defaultRole: config.defaultRole,
        groupRoles: config.groupRoles,
        enabled: config.enabled,
        enforced: config.enforced,
      };
      let saved: SsoConfig;
      try {
        saved = await saveSso(change);
      } catch (e) {
        // A different provider has to pass a test sign-in before it can be on: save it switched off.
        if (!(e instanceof ApiError) || e.code !== 'not_tested') throw e;
        saved = await saveSso({ ...change, enabled: false });
      }
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Change ${p.name}` : `Connect ${p.name}`}</DialogTitle>
          <DialogDescription>A new or changed provider is saved switched off. Run a test sign-in, then switch it on.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Protocol</span>
            {(['saml', 'oidc'] as const).map((x) => (
              <Button key={x} size="sm" variant={protocol === x ? 'primary' : 'secondary'} aria-pressed={protocol === x} onClick={() => setProtocol(x)}>
                {x === 'saml' ? 'SAML 2.0' : 'OpenID Connect'}
              </Button>
            ))}
          </div>

          <section className="space-y-3" aria-label="Step 1">
            <h3 className="text-sm font-medium text-foreground">1. In {p.name}</h3>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              {p.steps[protocol].map((s) => <li key={s}>{s}</li>)}
            </ol>
            {protocol === 'saml' ? (
              <div className="space-y-3">
                <CopyField id="sp-entity" label="Entity id (audience)" value={config.spEntityId} />
                <CopyField id="sp-acs" label="ACS address (reply URL)" value={config.acsUrl} />
                <CopyField id="sp-meta" label="Our metadata" value={config.spMetadataUrl} hint="Some providers can read everything from this address." />
              </div>
            ) : (
              <CopyField id="sp-redirect" label="Redirect address" value={config.redirectUri} />
            )}
          </section>

          <section className="space-y-3" aria-label="Step 2">
            <h3 className="text-sm font-medium text-foreground">2. {p.name}’s details</h3>
            {protocol === 'oidc' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="oidc-issuer" label="Issuer address" className="sm:col-span-2"><Input id="oidc-issuer" placeholder="https://" value={issuer} onChange={(e) => setIssuer(e.target.value)} /></Field>
                <Field id="oidc-client" label="Client id"><Input id="oidc-client" value={clientId} onChange={(e) => setClientId(e.target.value)} /></Field>
                <Field id="oidc-secret" label={editing && config.hasSecret ? 'Client secret (leave empty to keep)' : 'Client secret'}>
                  <PasswordInput id="oidc-secret" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
                </Field>
              </div>
            ) : (
              <Tabs value={source} onValueChange={(v) => setSource(v as SamlSource)}>
                <TabsList>
                  <TabsTrigger value="url">Metadata address</TabsTrigger>
                  <TabsTrigger value="xml">Paste metadata</TabsTrigger>
                  <TabsTrigger value="manual">Enter by hand</TabsTrigger>
                </TabsList>
                <TabsContent value="url" className="pt-3">
                  <Field id="saml-url" label="Metadata address" hint="We read the sign-in address and signing certificate from it. Save again later to pick up a new certificate.">
                    <Input id="saml-url" placeholder="https://" value={metadataUrl} onChange={(e) => setMetadataUrl(e.target.value)} />
                  </Field>
                </TabsContent>
                <TabsContent value="xml" className="pt-3">
                  <Field id="saml-xml" label="Metadata XML">
                    <Textarea id="saml-xml" rows={6} className="font-mono text-xs" placeholder="<EntityDescriptor …>" value={metadataXml} onChange={(e) => setMetadataXml(e.target.value)} />
                  </Field>
                </TabsContent>
                <TabsContent value="manual" className="space-y-3 pt-3">
                  <Field id="saml-entity" label="Provider’s entity id (issuer)"><Input id="saml-entity" value={entityId} onChange={(e) => setEntityId(e.target.value)} /></Field>
                  <Field id="saml-sso" label="Sign-in address (HTTP-Redirect)"><Input id="saml-sso" placeholder="https://" value={ssoUrl} onChange={(e) => setSsoUrl(e.target.value)} /></Field>
                  <Field id="saml-cert" label={keepCerts ? 'Signing certificate (leave empty to keep)' : 'Signing certificate'} hint="The X.509 certificate, as PEM or base64.">
                    <Textarea id="saml-cert" rows={4} className="font-mono text-xs" placeholder="-----BEGIN CERTIFICATE-----" value={certificate} onChange={(e) => setCertificate(e.target.value)} />
                  </Field>
                </TabsContent>
              </Tabs>
            )}
          </section>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!ready} loading={saving} onClick={() => void save()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
