'use client';

import { useEffect, useState } from 'react';
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, FormStack, Icon, Input, PasswordInput,
  Tabs, TabsContent, TabsList, TabsTrigger, toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  connectTeams, connectionLog, disconnect, makeWebhook, removeApp, saveApp, sendTest, startConnect, syncNow,
  type AtProvider, type Connection, type LogEntry, type Provider,
} from '@/lib/integrations';
import { serviceInfo } from './catalog';

export const STATUS: Record<Connection['status'], { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  connected: { label: 'Working', variant: 'success' },
  degraded: { label: 'Trouble syncing', variant: 'warning' },
  error: { label: 'Needs attention', variant: 'danger' },
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
const AT_PROVIDER: Record<AtProvider, string> = {
  revoked: 'Disconnected, and the service withdrew our access too.',
  not_offered: 'Disconnected. This service has no way for us to withdraw access, so remove the app from the account there too.',
  failed: "Disconnected here, but the service didn't confirm it withdrew our access. Remove the app from the account there to be sure.",
};

/** A read-only value with a copy button: redirect addresses, scopes, webhook addresses and secrets. */
export function CopyField({ id, label, value, hint }: { id: string; label: string; value: string; hint?: string }) {
  return (
    <Field id={id} label={label} hint={hint}>
      <div className="flex gap-2">
        <Input id={id} value={value} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" size="sm" variant="secondary" className="h-8" aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => void navigator.clipboard?.writeText(value).then(() => toast('Copied.'), () => toast('Copy it by hand: the browser blocked copying.'))}>
          <Icon name="content_copy" size={16} /> Copy
        </Button>
      </div>
    </Field>
  );
}

/**
 * A service's settings: connect or disconnect and see health (Connection), register the workspace's app with the
 * service (Setup, for admins), webhooks, and the history of syncs and calls.
 */
export function IntegrationDialog({ provider: p, onClose, onChanged }: { provider: Provider; onClose: () => void; onChanged: () => void }) {
  const info = serviceInfo(p.id);
  const connections = Array.isArray(p.connections) ? p.connections : [];
  const webhooks = p.id !== 'teams' && connections.some((c) => c.mine || p.workspaceLevel);
  const [tab, setTab] = useState(!p.configured && p.canSetUp ? 'setup' : 'connection');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Icon name={info.icon} size={20} /> {p.name}</DialogTitle>
          <DialogDescription>{info.description} {p.workspaceLevel ? 'Connected once for the whole workspace.' : 'Each person connects their own account.'}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="connection">Connection</TabsTrigger>
            {p.canSetUp && <TabsTrigger value="setup">Setup</TabsTrigger>}
            {webhooks && <TabsTrigger value="webhook">Webhook</TabsTrigger>}
            {connections.length > 0 && <TabsTrigger value="history">History</TabsTrigger>}
          </TabsList>
          <TabsContent value="connection"><ConnectionTab provider={p} onChanged={onChanged} goToSetup={() => setTab('setup')} /></TabsContent>
          {p.canSetUp && <TabsContent value="setup"><SetupTab provider={p} onChanged={onChanged} /></TabsContent>}
          {webhooks && <TabsContent value="webhook"><WebhookTab provider={p} /></TabsContent>}
          {connections.length > 0 && <TabsContent value="history"><HistoryTab provider={p} /></TabsContent>}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function useRun(onChanged: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function ConnectionTab({ provider: p, onChanged, goToSetup }: { provider: Provider; onChanged: () => void; goToSetup: () => void }) {
  const { busy, run } = useRun(onChanged);
  const [hook, setHook] = useState('');
  const connections = Array.isArray(p.connections) ? p.connections : [];
  const isTeams = p.id === 'teams';
  const connect = () => void run(async () => { const r = await startConnect(p.id); window.location.assign(r.url); });
  return (
    <div className="space-y-4 text-sm">
      {connections.length === 0 && !p.configured && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="font-medium text-foreground">Not set up yet</p>
          <p className="text-muted-foreground">{p.name} needs an app registered with it before anyone can connect.</p>
          {p.canSetUp ? <Button size="sm" onClick={goToSetup}>Set it up</Button> : <p className="text-muted-foreground">Ask someone who manages the workspace to set it up.</p>}
        </div>
      )}
      {connections.length === 0 && p.configured && !isTeams && (
        p.canConnect
          ? <div className="space-y-2"><p className="text-muted-foreground">You'll sign in at {p.name} and come back here.</p><Button size="sm" disabled={busy} onClick={connect}>Connect {p.name}</Button></div>
          : <p className="text-muted-foreground">Someone who manages the workspace connects {p.name}.</p>
      )}
      {isTeams && connections.length === 0 && (
        p.canConnect ? (
          <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void run(() => connectTeams(hook), 'Teams is connected.'); }}>
            <FormStack>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">{serviceInfo('teams').steps?.map((s) => <li key={s}>{s}</li>)}</ol>
              <Field id="teams-hook" label="Incoming webhook address" hint="Stored encrypted and never shown again."><Input id="teams-hook" type="url" value={hook} onChange={(e) => setHook(e.target.value)} required /></Field>
              <div><Button type="submit" size="sm" disabled={busy || !hook.trim()}>Connect Teams</Button></div>
            </FormStack>
          </form>
        ) : <p className="text-muted-foreground">Someone who manages the workspace connects Teams.</p>
      )}
      {connections.map((c) => <ConnectionCard key={c.id} provider={p} conn={c} onChanged={onChanged} />)}
      {p.configured && !isTeams && connections.length > 0 && !connections.some((c) => c.mine) && p.canConnect && !p.workspaceLevel && (
        <Button size="sm" variant="outline" disabled={busy} onClick={connect}>Connect your own {p.name} account</Button>
      )}
    </div>
  );
}

function ConnectionCard({ provider: p, conn: c, onChanged }: { provider: Provider; conn: Connection; onChanged: () => void }) {
  const { busy, run } = useRun(onChanged);
  const [confirm, setConfirm] = useState(false);
  const [text, setText] = useState('');
  const [channel, setChannel] = useState('');
  const s = STATUS[c.status];
  return (
    <section aria-label={`${c.account || p.name} connection`} className="space-y-3 rounded-md border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{c.account || p.name}</p>
          <p className="text-muted-foreground">Connected by {c.connectedByName}{c.mine ? ' (you)' : ''}. Last sync {when(c.lastSyncAt)}. Last webhook {when(c.lastWebhookAt)}.</p>
        </div>
        <Badge variant={s.variant}>{s.label}</Badge>
      </div>
      {p.calendar && (
        <p className="text-xs text-muted-foreground">
          {c.lastAutoSync
            ? `Syncs on its own every 15 minutes. Last automatic sync ${when(c.lastAutoSync.at)}: ${c.lastAutoSync.ok ? c.lastAutoSync.detail : `failed (${c.lastAutoSync.detail})`}.`
            : c.status === 'error' ? 'Automatic sync has stopped after repeated failures. Use Sync now, or connect again.' : 'Syncs on its own every 15 minutes.'}
        </p>
      )}
      {c.lastError && <p role="status" className="text-destructive">{c.lastError}{c.failures > 1 ? ` (${c.failures} failures in a row)` : ''}</p>}
      <div className="flex flex-wrap gap-2">
        {c.mine && p.id !== 'teams' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => syncNow(c.id), p.calendar ? 'Synced.' : 'Checked: it works.')}>{p.calendar ? 'Sync now' : 'Check it works'}</Button>}
        {!confirm && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(true)}>Disconnect</Button>}
        {confirm && (
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground">Disconnect {c.account || p.name}?</span>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void run(async () => { const r = await disconnect(c.id); toast(AT_PROVIDER[r?.atProvider ?? 'not_offered']); })}>Disconnect</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
          </span>
        )}
      </div>
      {p.workspaceLevel && (
        <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void run(() => sendTest(p.id, text, channel || undefined), 'Sent.'); }} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
          {p.id === 'slack' && <Field id={`ch-${c.id}`} label="Channel ID" hint="In Slack: the channel's details, at the bottom." className="w-44"><Input id={`ch-${c.id}`} value={channel} onChange={(e) => setChannel(e.target.value)} /></Field>}
          <Field id={`tx-${c.id}`} label="Send a test message" className="min-w-48 flex-1"><Input id={`tx-${c.id}`} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={busy || !text.trim() || (p.id === 'slack' && !channel.trim())}>Send</Button>
        </form>
      )}
    </section>
  );
}

function SetupTab({ provider: p, onChanged }: { provider: Provider; onChanged: () => void }) {
  const info = serviceInfo(p.id);
  const { busy, run } = useRun(onChanged);
  const [clientId, setClientId] = useState(p.clientId ?? '');
  const [secret, setSecret] = useState('');
  const own = p.setup === 'workspace';
  const connected = (Array.isArray(p.connections) ? p.connections : []).length > 0;
  const changingClient = own && clientId.trim() !== (p.clientId ?? '') && connected;
  const scopes = p.scopes.split(/[\s,]+/).filter(Boolean);
  return (
    <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void run(async () => { await saveApp(p.id, clientId.trim(), secret.trim()); setSecret(''); }, `${p.name} is set up.`); }}>
      <FormStack>
        <p role="status" className="rounded-md bg-muted p-2 text-sm">
          {own ? `Signs in with this workspace's own ${p.name} app.` : p.setup === 'installation' ? `Signs in with the app set up for this installation. Add your own to use your company's ${p.name} app instead.` : `No ${p.name} app yet: add one below and people can connect.`}
        </p>
        {info.steps && (
          <div className="space-y-1 text-sm">
            <p className="font-medium text-foreground">At {info.console ? <a href={info.console.url} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">{info.console.label}<Icon name="open_in_new" size={14} className="ml-0.5 inline" /></a> : p.name}</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">{info.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </div>
        )}
        {p.redirectUri && <CopyField id={`ru-${p.id}`} label="Redirect address" value={p.redirectUri} hint="Register this exactly, or the sign-in is refused." />}
        {scopes.length > 0 && <CopyField id={`sc-${p.id}`} label="Scopes" value={scopes.join(' ')} hint={`${scopes.length} ${scopes.length === 1 ? 'permission' : 'permissions'} to allow.`} />}
        <Field id={`ci-${p.id}`} label="Client ID"><Input id={`ci-${p.id}`} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required /></Field>
        <Field id={`cs-${p.id}`} label="Client secret" hint={own ? 'Saved and hidden. Leave empty to keep it, or paste a new one.' : 'Stored encrypted and never shown again.'}>
          <PasswordInput id={`cs-${p.id}`} value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" required={!own} />
        </Field>
        {changingClient && <p role="alert" className="text-sm text-warning">Connections made with the old app stop working when their access runs out: people connect again.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy || !clientId.trim() || (!own && !secret.trim())}>{own ? 'Save changes' : 'Save app'}</Button>
          {own && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => removeApp(p.id), `Removed this workspace's ${p.name} app.`)}>Remove this app</Button>}
        </div>
      </FormStack>
    </form>
  );
}

function WebhookTab({ provider: p }: { provider: Provider }) {
  const info = serviceInfo(p.id);
  const connections = (Array.isArray(p.connections) ? p.connections : []).filter((c) => c.mine || p.workspaceLevel);
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">{info.webhook ?? 'Give the service this address and secret where it asks for a webhook.'} Calls without a valid signature are refused and logged.</p>
      {connections.map((c) => <WebhookCard key={c.id} provider={p} conn={c} />)}
    </div>
  );
}

function WebhookCard({ provider: p, conn: c }: { provider: Provider; conn: Connection }) {
  const info = serviceInfo(p.id);
  const [shown, setShown] = useState<{ url: string; secret: string } | null>(null);
  const [theirs, setTheirs] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async (secret?: string) => {
    setBusy(true);
    try {
      setShown(await makeWebhook(c.id, secret));
      setTheirs('');
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={`Webhook for ${c.account || p.name}`} className="space-y-3 rounded-md border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-foreground">{c.account || p.name}</p>
        <Badge variant={c.hasWebhookSecret ? 'success' : 'neutral'}>{c.hasWebhookSecret ? 'Webhook set up' : 'No webhook yet'}</Badge>
      </div>
      {info.providerSecret ? (
        <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void make(theirs.trim()); }} className="flex flex-wrap items-end gap-2">
          <Field id={`ps-${c.id}`} label={info.providerSecret} className="min-w-56 flex-1"><PasswordInput id={`ps-${c.id}`} value={theirs} onChange={(e) => setTheirs(e.target.value)} autoComplete="off" /></Field>
          <Button type="submit" size="sm" disabled={busy || theirs.trim().length < 8}>{c.hasWebhookSecret ? 'Replace' : 'Save'}</Button>
        </form>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void make()}>{c.hasWebhookSecret ? 'Make a new secret' : 'Set up webhook'}</Button>
      )}
      {shown && (
        <div role="status" className="space-y-2">
          <CopyField id={`wu-${c.id}`} label="Webhook address" value={shown.url} />
          {!info.providerSecret && <CopyField id={`ws-${c.id}`} label="Secret" value={shown.secret} hint="Shown once. Making a new one stops the old one working." />}
        </div>
      )}
    </section>
  );
}

function HistoryTab({ provider: p }: { provider: Provider }) {
  const connections = Array.isArray(p.connections) ? p.connections : [];
  return <div className="space-y-4">{connections.map((c) => <HistoryList key={c.id} conn={c} title={connections.length > 1 ? c.account || p.name : undefined} />)}</div>;
}

function HistoryList({ conn: c, title }: { conn: Connection; title?: string }) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    connectionLog(c.id).then((l) => live && setLog(l), (e) => live && setError(errorMessage(e)));
    return () => { live = false; };
  }, [c.id]);
  return (
    <div className="space-y-1 text-sm">
      {title && <p className="font-medium text-foreground">{title}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {log === null && !error && <p className="text-muted-foreground">Loading…</p>}
      {log && (
        <ul aria-label="History" className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {log.length === 0 && <li className="px-3 py-2 text-muted-foreground">Nothing yet.</li>}
          {log.map((l) => (
            <li key={l.id} className="flex items-start gap-2 px-3 py-2">
              <Icon name={l.ok ? 'check_circle' : 'error'} size={16} className={l.ok ? 'mt-0.5 text-success' : 'mt-0.5 text-destructive'} />
              <span className="min-w-0 flex-1"><span className="font-medium text-foreground">{l.kind}</span> <span className="text-muted-foreground">{l.detail}</span></span>
              <span className="shrink-0 text-xs text-muted-foreground">{when(l.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
