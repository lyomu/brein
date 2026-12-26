'use client';

import { useEffect, useState } from 'react';
import { Badge, EmptyState, Icon, Page, Section, toast } from '@company-brain/design-system';

import { listProviders, type Connection, type Provider } from '@/lib/integrations';
import { McpPanel } from '@/components/integrations/mcp-panel';
import { useData } from '@/lib/use-data';
import { serviceInfo } from './catalog';
import { IntegrationDialog, STATUS } from './integration-dialog';

const RANK: Record<Connection['status'], number> = { connected: 0, degraded: 1, error: 2 };

/** The card's badge: the worst connection's health, else whether it can be connected. */
function badgeFor(p: Provider): { label: string; variant: 'success' | 'warning' | 'danger' | 'info' | 'outline' } {
  const conns = Array.isArray(p.connections) ? p.connections : [];
  if (conns.length > 0) {
    const worst = conns.reduce((a, c) => (RANK[c.status] > RANK[a.status] ? c : a));
    return { label: conns.length > 1 ? `${STATUS[worst.status].label} · ${conns.length} accounts` : STATUS[worst.status].label, variant: STATUS[worst.status].variant };
  }
  return p.configured ? { label: 'Ready to connect', variant: 'info' } : { label: 'Needs setup', variant: 'outline' };
}

/** Admin → Integrations: every service as a card; its settings open in a dialog. */
export function IntegrationsPage() {
  const providers = useData('integrations', () => listProviders(), []);
  const list = Array.isArray(providers.data) ? providers.data : [];
  const [open, setOpen] = useState<string | null>(null);
  const has = (p: Provider) => Array.isArray(p.connections) && p.connections.length > 0;
  const groups = [
    { key: 'connected', title: 'Connected', items: list.filter(has) },
    { key: 'ready', title: 'Ready to connect', items: list.filter((p) => !has(p) && p.configured) },
    { key: 'setup', title: 'Needs setup', description: 'An app has to be registered with these services first. Open one to see how.', items: list.filter((p) => !has(p) && !p.configured) },
  ].filter((g) => g.items.length > 0);
  const current = list.find((p) => p.id === open);

  // Back from a sign-in: say how it went, and reopen that service.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const connected = q.get('connected');
    if (connected) {
      toast('Connected.');
      setOpen(connected);
    }
    if (q.get('error')) toast(q.get('error') ?? 'That did not work.');
    if (connected || q.get('error')) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  return (
    <Page title="Integrations" description="Connect the services your company already uses, check that they sync, and add outside tool servers for agents.">
      {providers.error && <p role="alert" className="text-sm text-destructive">{providers.error}</p>}
      {list.length === 0 && !providers.error && <EmptyState icon="extension" title="Nothing to connect yet" description="Services you can connect will show here." />}
      {groups.map((g) => (
        <Section key={g.key} title={`${g.title} (${g.items.length})`} description={g.description}>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.items.map((p) => <ServiceCard key={p.id} provider={p} onOpen={() => setOpen(p.id)} />)}
          </ul>
        </Section>
      ))}
      <McpPanel />
      {current && <IntegrationDialog provider={current} onClose={() => setOpen(null)} onChanged={() => void providers.reload()} />}
    </Page>
  );
}

function ServiceCard({ provider: p, onOpen }: { provider: Provider; onOpen: () => void }) {
  const info = serviceInfo(p.id);
  const badge = badgeFor(p);
  const conns = Array.isArray(p.connections) ? p.connections : [];
  const problem = conns.find((c) => c.lastError)?.lastError;
  return (
    <li>
      <button type="button" onClick={onOpen} aria-label={`${p.name} settings`}
        className="flex h-full w-full cursor-pointer flex-col gap-3 rounded-lg border border-border bg-card p-4 text-left shadow-card transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex w-full items-start gap-3">
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-foreground"><Icon name={info.icon} size={20} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-foreground">{p.name}</span>
            <span className="block text-xs text-muted-foreground">{p.workspaceLevel ? 'For the whole workspace' : 'Each person connects their own'}{p.calendar ? ' · calendar sync' : ''}</span>
          </span>
          <Icon name="settings" size={18} className="shrink-0 text-muted-foreground" />
        </span>
        <span className="line-clamp-2 text-sm text-muted-foreground">{info.description}</span>
        <span className="mt-auto flex w-full flex-wrap items-center gap-2">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {conns.length === 1 && <span className="min-w-0 truncate text-xs text-muted-foreground">{conns[0]?.account}</span>}
          {p.setup === 'workspace' && <span className="text-xs text-muted-foreground">Your own app</span>}
        </span>
        {problem && <span className="line-clamp-1 text-xs text-destructive">{problem}</span>}
      </button>
    </li>
  );
}
