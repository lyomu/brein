'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, Card, EmptyState, Field, Heading, Input, Page, Section, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  connectTeams, connectionLog, disconnect, listProviders, makeWebhook, sendTest, startConnect, syncNow,
  type Connection, type LogEntry, type Provider,
} from '@/lib/integrations';
import { McpPanel } from '@/components/integrations/mcp-panel';
import { useData } from '@/lib/use-data';

const STATUS: Record<Connection['status'], string> = { connected: 'Working', degraded: 'Trouble syncing', error: 'Needs attention' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');

/** Admin → Integrations: connect an account, see sync health, set up webhooks, send a test message. */
export function IntegrationsPage() {
  const providers = useData('integrations', () => listProviders(), []);
  const list = Array.isArray(providers.data) ? providers.data : [];
  const hasConnections = (p: Provider) => Array.isArray(p.connections) && p.connections.length > 0;
  const connected = list.filter(hasConnections);
  const available = list.filter((p) => !hasConnections(p) && p.configured);
  const unconfigured = list.filter((p) => !hasConnections(p) && !p.configured);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('connected')) toast('Connected.');
    if (q.get('error')) toast(q.get('error') ?? 'That did not work.');
  }, []);

  return (
    <Page title="Integrations" description="Connect the services your company already uses, check that they sync, and add outside tool servers for agents.">
        {providers.error && <p role="alert" className="text-sm text-destructive">{providers.error}</p>}
        {list.length === 0 && !providers.error && <EmptyState icon="extension" title="Nothing to connect yet" description="Services you can connect will show here." />}
        {connected.length > 0 && (
          <Section title={`Connected (${connected.length})`}>
            <ul className="grid gap-3 lg:grid-cols-2">
              {connected.map((p) => <ProviderCard key={p.id} provider={p} onChanged={() => void providers.reload()} />)}
            </ul>
          </Section>
        )}
        {available.length > 0 && (
          <Section title="Available to connect">
            <Card padding="none">
              <ul className="divide-y divide-border">
                {available.map((p) => <ProviderCard key={p.id} compact provider={p} onChanged={() => void providers.reload()} />)}
              </ul>
            </Card>
          </Section>
        )}
        {unconfigured.length > 0 && (
          <Section title="Needs setting up by an administrator" description="These services need their app credentials added to the installation before anyone can connect them.">
            <Card padding="none">
              <ul className="divide-y divide-border">
                {unconfigured.map((p) => <ProviderCard key={p.id} compact provider={p} onChanged={() => void providers.reload()} />)}
              </ul>
            </Card>
          </Section>
        )}
        <McpPanel />
      </Page>
  );
}

function ProviderCard({ provider: p, onChanged, compact }: { provider: Provider; onChanged: () => void; compact?: boolean }) {
  const [hook, setHook] = useState('');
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
  const connections = Array.isArray(p.connections) ? p.connections : [];
  const isTeams = p.id === 'teams';
  const scope = `${p.workspaceLevel ? 'For the whole workspace' : 'Your own account'}${p.calendar ? ', calendar sync' : ''}`;
  if (compact && !(p.canConnect && isTeams)) {
    return (
      <li className="flex flex-wrap items-center gap-3 px-4 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-foreground">{p.name}</span>
          <span className="block text-xs text-muted-foreground">{scope}</span>
        </span>
        {!p.configured && <Badge variant="outline">Not set up</Badge>}
        {p.configured && !p.canConnect && <span className="text-xs text-muted-foreground">An admin connects this</span>}
        {p.canConnect && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { const r = await startConnect(p.id); window.location.assign(r.url); })}>Connect {p.name}</Button>}
      </li>
    );
  }
  return (
    <li className={compact ? 'space-y-2 px-4 py-3' : 'space-y-2 rounded-lg border border-border bg-card p-3'}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <Heading size="section">{p.name}</Heading>
          <p className="text-xs text-muted-foreground">{scope}</p>
        </div>
        {!p.configured && <Badge variant="outline">Not set up</Badge>}
      </div>
      {p.canConnect && !isTeams && connections.length === 0 && (
        <Button size="sm" disabled={busy} onClick={() => void run(async () => { const r = await startConnect(p.id); window.location.assign(r.url); })}>Connect {p.name}</Button>
      )}
      {p.canConnect && isTeams && connections.length === 0 && (
        <form
          onSubmit={(e) => { e.preventDefault(); void run(() => connectTeams(hook), 'Saved.'); setHook(''); }}
          className="flex items-end gap-4"
        >
          <Field id="teams-hook" label="Incoming webhook address" className="flex-1"><Input id="teams-hook" type="url" value={hook} onChange={(e) => setHook(e.target.value)} required /></Field>
          <Button type="submit" size="sm" disabled={busy}>Save</Button>
        </form>
      )}
      <ul className="space-y-2">
        {connections.map((c) => <ConnectionRow key={c.id} provider={p} conn={c} busy={busy} run={run} />)}
      </ul>
    </li>
  );
}

function ConnectionRow({ provider: p, conn: c, busy, run }: { provider: Provider; conn: Connection; busy: boolean; run: (fn: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [secret, setSecret] = useState<{ url: string; secret: string } | null>(null);
  const [text, setText] = useState('');
  const [channel, setChannel] = useState('');
  return (
    <li className="space-y-2 border-t border-border pt-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{c.account || p.name}</p>
          <p className="text-muted-foreground">Connected by {c.connectedByName}. Last sync {when(c.lastSyncAt)}. Last webhook {when(c.lastWebhookAt)}.</p>
        </div>
        <Badge variant={c.status === 'connected' ? 'success' : c.status === 'degraded' ? 'warning' : 'danger'}>{STATUS[c.status]}</Badge>
      </div>
      {p.calendar && (
        <p className="text-xs text-muted-foreground">
          {c.lastAutoSync
            ? `Syncs on its own every 15 minutes. Last automatic sync ${when(c.lastAutoSync.at)}: ${c.lastAutoSync.ok ? c.lastAutoSync.detail : `failed (${c.lastAutoSync.detail})`}.`
            : c.status === 'error'
              ? 'Automatic sync has stopped after repeated failures. Use Sync now, or connect again.'
              : 'Syncs on its own every 15 minutes.'}
        </p>
      )}
      {c.lastError && <p role="status" className="text-destructive">{c.lastError}{c.failures > 1 ? ` (${c.failures} failures in a row)` : ''}</p>}
      <div className="flex flex-wrap gap-1">
        {c.mine && p.id !== 'teams' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => syncNow(c.id), 'Synced.')}>Sync now</Button>}
        {p.id !== 'teams' && (c.mine || p.workspaceLevel) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => setSecret(await makeWebhook(c.id)))}>{c.hasWebhookSecret ? 'New webhook secret' : 'Set up webhook'}</Button>}
        <Button size="sm" variant="ghost" onClick={() => void connectionLog(c.id).then(setLog).catch((e) => toast(errorMessage(e)))}>History</Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => void run(() => disconnect(c.id), 'Disconnected.')}>Disconnect</Button>
      </div>
      {secret && (
        <div role="status" className="rounded-md bg-muted p-2">
          <p>Give the service this address and secret. The secret is shown once.</p>
          <p className="break-all font-medium text-foreground">{secret.url}</p>
          <p className="break-all font-medium text-foreground">{secret.secret}</p>
        </div>
      )}
      {p.workspaceLevel && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => sendTest(p.id, text, channel || undefined), 'Sent.'); }} className="flex flex-wrap items-end gap-4">
          {p.id === 'slack' && <Field id={`ch-${c.id}`} label="Channel id"><Input id={`ch-${c.id}`} value={channel} onChange={(e) => setChannel(e.target.value)} /></Field>}
          <Field id={`tx-${c.id}`} label="Test message" className="flex-1"><Input id={`tx-${c.id}`} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>Send</Button>
        </form>
      )}
      {log && (
        <ul aria-label="History" className="max-h-40 overflow-y-auto">
          {log.length === 0 && <li className="text-muted-foreground">Nothing yet.</li>}
          {log.map((l) => <li key={l.id} className={l.ok ? 'text-muted-foreground' : 'text-destructive'}>{when(l.at)}: {l.kind}, {l.detail}</li>)}
        </ul>
      )}
    </li>
  );
}
