'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  CheckField,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
  FormStack,
  List,
  ListRow,
  Page,
  Section,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import {
  supportAccess,
  changeSummary,
  repairNames,
  supportAreas,
  supportPageName,
  supportRepairs,
  type SupportArea,
  type SupportRepair,
  type SupportGrantView,
  type SupportSessionView,
} from '@/lib/support-access';
import { useData } from '@/lib/use-data';

const empty = { grants: [], sessions: [], maxHours: 72 };

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';

const areaList = (areas: string[]) => areas.map((a) => supportAreas.find((s) => s.value === a)?.label ?? a).join('; ');

const hourOptions = [1, 4, 8, 24, 48, 72].map((h) => ({ value: h, label: h === 1 ? '1 hour' : `${h} hours` }));

const ended: Record<string, string> = { left: 'Support left', revoked: 'Revoked', expired: 'Time ran out' };

type Answer = { kind: 'approve'; grant: SupportGrantView } | { kind: 'offer' } | { kind: 'revoke'; grant: SupportGrantView };

/**
 * Administration → Support access (ADR 0041 decisions 29-35). Company Brain support can look inside the workspace only when an
 * owner or admin says so: read-only, only the areas chosen, for at most 72 hours. Every page support opens is listed here.
 */
export function SupportAccessPage() {
  const access = useData('support-access', () => supportAccess.list(), empty);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const data = access.data;
  const grants = data?.grants ?? [];
  const requests = grants.filter((g) => g.status === 'requested');
  const active = grants.filter((g) => g.status === 'active');
  const past = grants.filter((g) => g.status !== 'requested' && g.status !== 'active');

  const decline = async (g: SupportGrantView) => {
    try {
      await supportAccess.decline(g.id);
      toast('Request declined. Support hasn’t been let in.');
      void access.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  return (
    <Page
      title="Support access"
      description="Let Company Brain support look at your workspace to help with a problem. They can only read, only what you choose, for at most 72 hours, and you can end it at any time. You can also let them make a few repairs."
      actions={
        data && (
          <Button variant="secondary" onClick={() => setAnswer({ kind: 'offer' })}>
            Offer access
          </Button>
        )
      }
    >
      {!data && access.error && <p className="text-muted-foreground">{access.error}</p>}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">
            Support never sees chat, mail, meeting transcripts, AI conversations, people’s HR records, leave, reviews or finance, nor anything
            private or in draft. They don’t appear as a person in your workspace and can’t change anything, apart from the repairs you allow,
            each kept here with what it was before and after.
          </p>

          <Section title="Requests">
            {requests.length === 0 ? (
              <p className="text-sm text-muted-foreground">Support hasn’t asked for anything.</p>
            ) : (
              <List aria-label="Requests from support">
                {requests.map((g) => (
                  <ListRow
                    key={g.id}
                    title={`${g.requestedBy ?? 'Support'} asked on ${when(g.createdAt)}`}
                    detail={g.reason}
                    actions={
                      <span className="flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => void decline(g)}>
                          Decline
                        </Button>
                        <Button size="sm" onClick={() => setAnswer({ kind: 'approve', grant: g })}>
                          Approve…
                        </Button>
                      </span>
                    }
                  />
                ))}
              </List>
            )}
          </Section>

          <Section title="Active access">
            {active.length === 0 ? (
              <p className="text-sm text-muted-foreground">Support can’t get in right now.</p>
            ) : (
              <List aria-label="Active support access">
                {active.map((g) => (
                  <ListRow
                    key={g.id}
                    title={g.kind === 'break_glass' ? `Emergency access: ${areaList(g.areas)}` : areaList(g.areas)}
                    detail={[
                      g.kind === 'break_glass'
                        ? `For ${g.requestedBy ?? 'Company Brain'}, approved by two Company Brain owners for a security incident: ${g.reason}`
                        : `${g.offered ? 'Offered' : `Asked by ${g.requestedBy ?? 'support'}`}${g.decidedBy ? `, approved by ${g.decidedBy}` : ''}`,
                      (g.repairs ?? []).length > 0 ? `can ${(g.repairs ?? []).map((r) => (repairNames[r] ?? r).toLowerCase()).join('; ')}` : null,
                      `until ${when(g.expiresAt)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    meta={<Badge variant="success">Active</Badge>}
                    actions={
                      <Button size="sm" variant="danger" onClick={() => setAnswer({ kind: 'revoke', grant: g })}>
                        Revoke
                      </Button>
                    }
                  />
                ))}
              </List>
            )}
          </Section>

          <Section title="Sessions" description="Each time support came in, and every page they opened.">
            {data.sessions.length === 0 ? (
              <EmptyState icon="support_agent" title="No sessions yet" description="When support comes in, the session and the pages they open appear here." />
            ) : (
              <List aria-label="Support sessions">
                {data.sessions.map((s) => (
                  <SessionRow key={s.id} session={s} />
                ))}
              </List>
            )}
          </Section>

          {past.length > 0 && (
            <Section title="History">
              <List aria-label="Past support access">
                {past.map((g) => (
                  <ListRow
                    key={g.id}
                    title={g.kind === 'break_glass' ? 'Emergency access by Company Brain' : g.offered ? 'Offered by the workspace' : `Asked by ${g.requestedBy ?? 'support'}`}
                    detail={[g.reason, g.areas.length > 0 ? areaList(g.areas) : null, when(g.createdAt)].filter(Boolean).join(' · ')}
                    meta={<Badge variant="neutral">{g.status === 'declined' ? 'Declined' : g.status === 'revoked' ? 'Revoked' : 'Expired'}</Badge>}
                  />
                ))}
              </List>
            </Section>
          )}
        </>
      )}

      <Dialog open={answer !== null} onOpenChange={(o) => !o && setAnswer(null)}>
        <DialogContent size="sm">
          {answer?.kind === 'revoke' && <RevokeForm grant={answer.grant} onDone={() => { setAnswer(null); void access.reload(); }} onCancel={() => setAnswer(null)} />}
          {answer && answer.kind !== 'revoke' && (
            <GiveForm
              key={answer.kind === 'approve' ? answer.grant.id : 'offer'}
              grant={answer.kind === 'approve' ? answer.grant : null}
              maxHours={data?.maxHours ?? 72}
              onDone={() => {
                setAnswer(null);
                void access.reload();
              }}
              onCancel={() => setAnswer(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

/** Approve a request, or offer access without being asked: the areas, how long, and for an offer what to look at. */
function GiveForm({ grant, maxHours, onDone, onCancel }: { grant: SupportGrantView | null; maxHours: number; onDone: () => void; onCancel: () => void }) {
  const [areas, setAreas] = useState<SupportArea[]>(['work']);
  const [fixes, setFixes] = useState<SupportRepair[]>([]);
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (a: SupportArea, on: boolean) => {
    setAreas((now) => (on ? [...new Set([...now, a])] : now.filter((x) => x !== a)));
    // A repair needs its area: closing the area drops its repairs.
    if (!on) setFixes((now) => now.filter((r) => supportRepairs.find((x) => x.value === r)?.area !== a));
  };
  const toggleFix = (r: SupportRepair, on: boolean) => setFixes((now) => (on ? [...new Set([...now, r])] : now.filter((x) => x !== r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (grant) await supportAccess.approve(grant.id, areas, hours, fixes);
      else await supportAccess.offer(areas, hours, reason.trim(), fixes);
      toast(grant ? 'Approved. Support can come in until the time you chose.' : 'Offered. Support can come in until the time you chose.');
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{grant ? 'Approve support access' : 'Offer support access'}</DialogTitle>
        <DialogDescription>
          {grant ? `${grant.requestedBy ?? 'Support'} asked: “${grant.reason}”` : 'Any Company Brain support staff member can use it while it lasts.'}
        </DialogDescription>
      </DialogHeader>
      <FormStack>
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium">What support can open</legend>
          {supportAreas.map((a) => (
            <CheckField key={a.value} id={`support-area-${a.value}`} label={a.label} hint={a.detail}>
              <Checkbox id={`support-area-${a.value}`} checked={areas.includes(a.value)} onCheckedChange={(v) => toggle(a.value, v === true)} />
            </CheckField>
          ))}
        </fieldset>
        <Field id="support-hours" label="For how long">
          <Dropdown
            id="support-hours"
            value={hours}
            options={hourOptions.filter((o) => o.value <= maxHours)}
            onChange={(v) => setHours(Number(v))}
          />
        </Field>
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium">Repairs support can make</legend>
          <p className="text-sm text-muted-foreground">Optional. Each one is kept with what it was before and after.</p>
          {supportRepairs.map((r) => (
            <CheckField key={r.value} id={`support-repair-${r.value}`} label={r.label} hint={areas.includes(r.area) ? r.detail : `Needs ${r.area === 'work' ? 'projects, tasks and wiki pages' : 'settings'} to be open.`}>
              <Checkbox
                id={`support-repair-${r.value}`}
                disabled={!areas.includes(r.area)}
                checked={fixes.includes(r.value)}
                onCheckedChange={(v) => toggleFix(r.value, v === true)}
              />
            </CheckField>
          ))}
        </fieldset>
        {!grant && (
          <Field id="support-reason" label="What should support look at?">
            <Textarea id="support-reason" required minLength={5} maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </FormStack>
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || areas.length === 0}>
          {busy ? 'Working…' : grant ? 'Approve' : 'Offer access'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function RevokeForm({ grant, onDone, onCancel }: { grant: SupportGrantView; onDone: () => void; onCancel: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function revoke() {
    setBusy(true);
    try {
      await supportAccess.revoke(grant.id);
      toast('Revoked. Support is out of your workspace.');
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle>Revoke support access?</DialogTitle>
        <DialogDescription>Any session using it ends straight away. Support would have to ask again.</DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => void revoke()}>
          {busy ? 'Working…' : 'Revoke'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function SessionRow({ session: s }: { session: SupportSessionView }) {
  const [open, setOpen] = useState(false);
  return (
      <ListRow
        title={`${s.staffName}, Company Brain support${s.kind === 'break_glass' ? ' (emergency access)' : ''}`}
        detail={`${areaList(s.areas)} · ${when(s.enteredAt ?? s.startedAt)}${s.endedAt ? ` to ${when(s.endedAt)}` : ` · until ${when(s.endsAt)}`} · ${s.views} ${s.views === 1 ? 'page' : 'pages'} opened${s.changes > 0 ? ` · ${s.changes} ${s.changes === 1 ? 'repair' : 'repairs'}` : ''}`}
        meta={
          s.endedAt ? (
            <Badge variant="neutral">{ended[s.endReason ?? ''] ?? 'Ended'}</Badge>
          ) : s.enteredAt ? (
            <Badge variant="warning" dot>
              In your workspace now
            </Badge>
          ) : (
            <Badge variant="neutral">Not started</Badge>
          )
        }
        actions={
          (s.views > 0 || s.changes > 0) && (
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide pages' : s.changes > 0 ? 'Pages and repairs' : 'Pages opened'}
            </Button>
          )
        }
      >
        {open && <PagesOpened session={s.id} />}
        {open && s.changes > 0 && <RepairsMade session={s.id} />}
      </ListRow>
  );
}

function RepairsMade({ session }: { session: string }) {
  const changes = useData(`support-changes-${session}`, () => supportAccess.changes(session), []);
  if (!changes.data) return <p className="order-last basis-full py-2 pl-4 text-sm text-muted-foreground">{changes.error ?? 'Loading…'}</p>;
  return (
    <ul aria-label="Repairs made" className="order-last basis-full space-y-1 py-2 pl-4 text-sm">
      {changes.data.map((c) => (
        <li key={c.id} className="flex justify-between gap-4">
          <span className="min-w-0">
            <span className="block">{c.label}</span>
            <span className="block text-muted-foreground">{changeSummary(c)}</span>
          </span>
          <span className="shrink-0 text-muted-foreground">{when(c.madeAt)}</span>
        </li>
      ))}
    </ul>
  );
}

function PagesOpened({ session }: { session: string }) {
  const pages = useData(`support-views-${session}`, () => supportAccess.views(session), []);
  if (!pages.data) return <p className="order-last basis-full py-2 pl-4 text-sm text-muted-foreground">{pages.error ?? 'Loading…'}</p>;
  return (
    <ul aria-label="Pages opened" className="order-last basis-full space-y-1 py-2 pl-4 text-sm">
      {pages.data.map((p) => {
        const page = supportPageName(p.path);
        return (
          <li key={p.path} className="flex justify-between gap-4">
            {page.href ? (
              <Link href={page.href} title={p.path} className="truncate underline-offset-2 hover:underline">
                {page.name}
              </Link>
            ) : (
              <span title={p.path} className="truncate">
                {page.name}
              </span>
            )}
            <span className="shrink-0 text-muted-foreground">
              {when(p.firstAt)}
              {p.times > 1 ? ` · ${p.times} times` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
