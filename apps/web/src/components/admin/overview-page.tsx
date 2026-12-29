'use client';

import Link from '@/lib/nav';
import { useEffect, useState } from 'react';
import { Badge, Card, Icon, Page, Section } from '@company-brain/design-system';

import { getRequests, type AccessRequest } from '@/lib/access';
import { actionLabel, listAudit, type AuditEntry } from '@/lib/audit';
import { getBilling, type BillingStatus } from '@/lib/billing';
import { listProviders, type Provider } from '@/lib/integrations';
import { mailHealth, type MailHealthView } from '@/lib/mail';
import { dollars, getBudget, type BudgetStatus } from '@/lib/memory';
import { getSso, type SsoConfig } from '@/lib/sso';
import { getWorkspaceSecurity, type WorkspaceSecurity } from '@/lib/workspace';

type Tone = 'good' | 'attention' | 'neutral';

interface Tile {
  key: string;
  title: string;
  value: string;
  detail: string;
  href: string;
  icon: string;
  tone: Tone;
}

const BADGE: Record<Tone, { variant: 'success' | 'warning' | 'neutral'; text: string }> = {
  good: { variant: 'success', text: 'Fine' },
  attention: { variant: 'warning', text: 'Needs a look' },
  neutral: { variant: 'neutral', text: 'Not set up' },
};

/** Settles every call, so one area the person can't see (or that is down) never empties the whole page. */
function settle<T>(p: Promise<T>): Promise<T | null> {
  return p.then((v) => v).catch(() => null);
}

interface Data {
  security: WorkspaceSecurity | null;
  billing: BillingStatus | null;
  sso: SsoConfig | null;
  providers: Provider[] | null;
  mail: MailHealthView | null;
  budget: BudgetStatus | null;
  requests: AccessRequest[] | null;
  audit: AuditEntry[] | null;
}

function tiles(d: Data): Tile[] {
  const out: Tile[] = [];
  if (d.security) {
    const without = d.security.withoutMfa.length;
    out.push({
      key: 'mfa', title: 'Two-step verification', icon: 'passkey', href: '/admin/security',
      value: `${d.security.members - without} of ${d.security.members}`,
      detail: d.security.requireMfa ? (without ? `Required; ${without} still without it` : 'Required, and everyone has it') : 'Not required',
      tone: without === 0 ? 'good' : d.security.requireMfa ? 'attention' : 'neutral',
    });
  }
  if (d.billing) {
    const limit = d.billing.seatsBilled ?? null;
    const full = limit !== null && d.billing.seatsUsed >= limit;
    out.push({
      key: 'seats', title: 'Seats and plan', icon: 'group', href: '/admin/billing',
      value: limit === null ? `${d.billing.seatsUsed} people` : `${d.billing.seatsUsed} of ${limit}`,
      detail: `Plan: ${d.billing.plan}${d.billing.paymentStage !== 'none' ? ' · payment overdue' : ''}`,
      tone: full || d.billing.paymentStage !== 'none' ? 'attention' : 'good',
    });
  }
  out.push({
    key: 'sso', title: 'Single sign-on', icon: 'passkey', href: '/admin/sso',
    value: d.sso?.enabled ? (d.sso.enforced ? 'On, required' : 'On') : 'Off',
    detail: d.sso?.enabled ? d.sso.issuer : 'People sign in with a password',
    tone: d.sso?.enabled ? 'good' : 'neutral',
  });
  if (d.providers) {
    const conns = d.providers.flatMap((p) => p.connections);
    const broken = conns.filter((c) => c.status !== 'connected');
    out.push({
      key: 'integrations', title: 'Integrations', icon: 'extension', href: '/admin/integrations',
      value: `${conns.length} connected`,
      detail: broken.length ? `${broken.length} with problems` : conns.length ? 'All working' : 'Nothing connected yet',
      tone: broken.length ? 'attention' : conns.length ? 'good' : 'neutral',
    });
  }
  if (d.mail && Array.isArray(d.mail.mailboxes)) {
    const bad = d.mail.mailboxes.filter((m) => m.health === 'needs_attention').length + d.mail.domainsBroken;
    out.push({
      key: 'mail', title: 'Mail', icon: 'mark_email_read', href: '/admin/mail',
      value: `${d.mail.mailboxes.length} mailboxes`,
      detail: bad ? `${bad} need attention` : d.mail.brainDomainIsPlaceholder ? 'Sending domain not set' : 'Mail is flowing',
      tone: bad || d.mail.brainDomainIsPlaceholder ? 'attention' : d.mail.mailboxes.length ? 'good' : 'neutral',
    });
  }
  if (d.budget) {
    out.push({
      key: 'ai', title: 'AI spend this month', icon: 'monitoring', href: '/admin/ai-usage',
      value: dollars(d.budget.spentMicros),
      detail: d.budget.limitMicros === null ? 'No monthly limit' : `${Math.round(d.budget.percent)}% of ${dollars(d.budget.limitMicros)}`,
      tone: d.budget.blocked || (d.budget.limitMicros !== null && d.budget.percent >= d.budget.alertPercent) ? 'attention' : 'good',
    });
  }
  if (d.requests) {
    const open = (Array.isArray(d.requests) ? d.requests : []).filter((r) => r.status === 'pending' && r.canDecide).length;
    out.push({
      key: 'requests', title: 'Access requests', icon: 'shield_person', href: '/admin/roles',
      value: String(open), detail: open ? 'Waiting for an answer' : 'Nothing waiting',
      tone: open ? 'attention' : 'good',
    });
  }
  // What needs a look comes first.
  const order: Record<Tone, number> = { attention: 0, good: 1, neutral: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}

/** Administration → Overview: the state of the workspace at a glance, each tile opening the screen behind it. */
export function AdminOverviewPage() {
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([
      settle(getWorkspaceSecurity()),
      settle(getBilling()),
      settle(getSso()),
      settle(listProviders()),
      settle(mailHealth()),
      settle(getBudget()),
      settle(getRequests()),
      settle(listAudit({})),
    ]).then(([security, billing, sso, providers, mail, budget, requests, audit]) => {
      if (live) setData({ security, billing, sso, providers, mail, budget, requests, audit });
    });
    return () => {
      live = false;
    };
  }, []);

  const shown = data ? tiles(data) : [];
  const recent = (data?.audit ?? []).slice(0, 8);

  return (
    <Page title="Administration" description="How the workspace is set up, with anything that needs a look first.">
      {!data && <p className="text-sm text-muted-foreground" role="status">Loading…</p>}
      {data && (
        <div className="space-y-6">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Workspace status">
            {shown.map((t) => (
              <li key={t.key}>
                <Link href={t.href} className="block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Card className="h-full space-y-2 p-4 transition-colors hover:bg-muted/50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                        <Icon name={t.icon} size={18} /> {t.title}
                      </span>
                      <Badge variant={BADGE[t.tone].variant}>{BADGE[t.tone].text}</Badge>
                    </div>
                    <p className="text-2xl font-semibold tabular-nums text-foreground">{t.value}</p>
                    <p className="text-sm text-muted-foreground">{t.detail}</p>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>

          {recent.length > 0 && (
            <Section title="Recent changes" actions={<Link href="/admin/audit" className="text-sm font-medium text-primary hover:underline">Open the audit log</Link>}>
              <Card className="divide-y divide-border">
                {recent.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
                    <p className="min-w-0 text-foreground">
                      <span className="font-medium">{e.actorName ?? 'The system'}</span> {actionLabel(e.action)}
                      {e.targetName && <span className="text-muted-foreground"> · {e.targetName}</span>}
                    </p>
                    <time dateTime={e.occurredAt} className="text-xs text-muted-foreground">
                      {new Date(e.occurredAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </time>
                  </div>
                ))}
              </Card>
            </Section>
          )}
        </div>
      )}
    </Page>
  );
}
