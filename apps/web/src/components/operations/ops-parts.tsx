'use client';

import { useEffect, useState } from 'react';
import { Badge, cn, Icon } from '@company-brain/design-system';

import { words } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { currentCurrency, moneyIn, setWorkspaceCurrency } from '@/lib/money';
import { APPROVER_LABEL, financeSettings, type ApprovalStep, type DeskRequest } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/** "3h", "2d", "25m": a span of time in its largest sensible unit. */
export function span(ms: number): string {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

type SlaState = { label: string; tone: 'neutral' | 'warning' | 'danger' | 'success' | 'info'; title: string } | null;

/**
 * Where a deadline stands: time left (warning when under a fifth of the time is left), overdue, met, or
 * paused while the request waits for the requester. Empty when there is no deadline.
 */
export function slaState(dueAt: string | null | undefined, createdAt: string, opts: { done?: boolean; met?: string | null; paused?: boolean; now?: number } = {}): SlaState {
  if (!dueAt) return null;
  const now = opts.now ?? Date.now();
  const due = new Date(dueAt).getTime();
  if (opts.met) {
    const late = new Date(opts.met).getTime() > due;
    return { label: late ? 'Met late' : 'Met', tone: late ? 'warning' : 'success', title: `Due ${shortDate(dueAt)}, met ${shortDate(opts.met)}` };
  }
  if (opts.done) return null;
  if (opts.paused) return { label: 'Paused', tone: 'neutral', title: 'Waiting for the requester: the clock is stopped.' };
  const left = due - now;
  if (left < 0) return { label: `${span(left)} over`, tone: 'danger', title: `Was due ${shortDate(dueAt)}` };
  const whole = Math.max(1, due - new Date(createdAt).getTime());
  return { label: `${span(left)} left`, tone: left < whole / 5 ? 'warning' : 'info', title: `Due ${new Date(dueAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` };
}

/** A request's resolution deadline as a chip. */
export function SlaChip({ r, now }: { r: Pick<DeskRequest, 'dueAt' | 'createdAt' | 'status'>; now?: number }) {
  const s = slaState(r.dueAt, r.createdAt, { done: r.status === 'resolved' || r.status === 'closed', paused: r.status === 'waiting', now });
  if (!s) return <span className="text-muted-foreground">–</span>;
  return <Badge variant={s.tone} dot title={s.title}>{s.label}</Badge>;
}

/**
 * The open tab, kept in the address with history.replaceState so a link or a refresh lands on the same
 * one. The first value comes from the page's searchParams rather than a hook.
 */
export function useUrlTab<T extends string>(tabs: readonly T[], initial?: string | null, param = 'tab'): [T, (t: T) => void] {
  const find = (t?: string | null) => tabs.find((x) => x === t) ?? tabs[0]!;
  const [tab, setTab] = useState<T>(() => find(initial));
  return [tab, (t) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set(param, t);
    window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
  }];
}

/** Writes filters into the address without a navigation; empty values are left out. */
export function writeQuery(values: Record<string, string | null | undefined>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(values)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  const q = url.searchParams.toString();
  window.history.replaceState(null, '', q ? `${url.pathname}?${q}` : url.pathname);
}

const STEP_ICON: Record<string, string> = { approved: 'check_circle', rejected: 'cancel', pending: 'radio_button_unchecked', skipped: 'remove_circle_outline' };
const STEP_TONE: Record<string, string> = { approved: 'text-success', rejected: 'text-destructive', pending: 'text-muted-foreground', skipped: 'text-faint-foreground' };

/** An approval chain, step by step, with who decided each and when. The step waiting now is marked. */
export function ApprovalSteps({ steps, compact = false }: { steps: readonly ApprovalStep[]; compact?: boolean }) {
  if (steps.length === 0) return null;
  const current = steps.find((s) => s.status === 'pending')?.id;
  if (compact) {
    return (
      <ol aria-label="Approvals" className="flex flex-wrap items-center gap-1 text-xs">
        {steps.map((s, i) => (
          <li key={s.id} className={cn('flex items-center gap-1', STEP_TONE[s.status], s.id === current && 'font-medium text-foreground')}>
            {i > 0 && <Icon name="chevron_right" size={14} className="text-faint-foreground" />}
            <Icon name={STEP_ICON[s.status] ?? 'help'} size={14} />
            <span>{APPROVER_LABEL[s.approver] ?? words(s.approver)}</span>
            <span className="sr-only">{words(s.status)}</span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol aria-label="Approvals" className="space-y-3">
      {steps.map((s) => (
        <li key={s.id} className="flex gap-3 text-sm">
          <Icon name={STEP_ICON[s.status] ?? 'help'} size={20} className={cn('mt-0.5 shrink-0', STEP_TONE[s.status])} />
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              {APPROVER_LABEL[s.approver] ?? words(s.approver)}
              {s.id === current && <Badge variant="warning" className="ml-2">Waiting</Badge>}
            </p>
            <p className="text-xs text-muted-foreground">
              {s.status === 'pending' ? (s.id === current ? 'Needs a decision' : 'After the step before') : s.status === 'skipped' ? 'Not needed' : `${words(s.status)} by ${s.decidedByName ?? 'someone'}${s.decidedAt ? `, ${shortDate(s.decidedAt)}` : ''}`}
            </p>
            {s.note && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{s.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The workspace's home currency: what budgets, reports and the ledger are kept in. */
/** The workspace currency; also keeps lib/money's default in step with it. */
export function useHomeCurrency() {
  const code = useData('finance-settings', () => financeSettings(), null).data?.homeCurrency;
  useEffect(() => setWorkspaceCurrency(code), [code]);
  return code ?? currentCurrency();
}

/** An amount in the currency it was spent in, with the home-currency figure under it when they differ. */
export function TwoAmounts({ cents, currency, homeCents, home }: { cents: number; currency: string; homeCents: number; home: string }) {
  return (
    <>
      <span className="block tabular-nums text-foreground">{moneyIn(cents, currency)}</span>
      {currency !== home && <span className="block text-xs tabular-nums text-muted-foreground">{moneyIn(homeCents, home)}</span>}
    </>
  );
}
