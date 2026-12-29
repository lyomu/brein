'use client';

import Link from '@/lib/nav';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
  Input,
  Page,
  Section,
  Switch,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { useData } from '@/lib/use-data';
import {
  getWorkspaceSecurity,
  sampleSecurity,
  saveWorkspaceSecurity,
  signOutEveryone,
  type WorkspaceSecurity,
} from '@/lib/workspace';

const SESSION_HOURS = [
  { value: '1', label: '1 hour' },
  { value: '8', label: '8 hours' },
  { value: '12', label: '12 hours (default)' },
  { value: '24', label: '1 day' },
  { value: '168', label: '7 days' },
  { value: '336', label: '14 days' },
  { value: '720', label: '30 days' },
];

const IDLE = [
  { value: '', label: 'Off' },
  { value: '15', label: 'After 15 minutes' },
  { value: '30', label: 'After 30 minutes' },
  { value: '60', label: 'After 1 hour' },
  { value: '240', label: 'After 4 hours' },
];

const GRACE = [
  { value: '0', label: 'Straight away' },
  { value: '7', label: 'In 7 days' },
  { value: '14', label: 'In 14 days' },
  { value: '30', label: 'In 30 days' },
];

interface Draft {
  requireMfa: boolean;
  graceDays: string;
  sessionHours: string;
  idleMinutes: string;
  ipText: string;
  googleLogin: boolean;
  microsoftLogin: boolean;
}

const LOGINS = [
  { key: 'google', field: 'googleLogin', label: 'Google' },
  { key: 'microsoft', field: 'microsoftLogin', label: 'Microsoft' },
] as const;

function draftOf(s: WorkspaceSecurity): Draft {
  return {
    requireMfa: s.requireMfa,
    graceDays: '',
    sessionHours: String(s.sessionHours),
    idleMinutes: s.idleMinutes ? String(s.idleMinutes) : '',
    ipText: s.ipAllow.join('\n'),
    googleLogin: s.googleLogin ?? true,
    microsoftLogin: s.microsoftLogin ?? true,
  };
}

function dateText(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Administration → Security policy: the owner's rules for signing in to this workspace (ADR 0033 update). */
export function SecurityPage() {
  const loaded = useData('workspace-security', getWorkspaceSecurity, sampleSecurity);
  const [s, setS] = useState<WorkspaceSecurity>(sampleSecurity);
  const [d, setD] = useState<Draft>(draftOf(sampleSecurity));
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded.data) return;
    setS(loaded.data);
    setD(draftOf(loaded.data));
  }, [loaded.data]);

  if (loaded.error && !loaded.data) {
    return (
      <Page title="Security policy">
        <EmptyState icon="lock" title="Only owners and admins can see the security policy" description={loaded.error} />
      </Page>
    );
  }

  const canEdit = s.canEdit;
  const ips = d.ipText.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  const dirty =
    d.requireMfa !== s.requireMfa || d.graceDays !== '' || d.sessionHours !== String(s.sessionHours) ||
    d.idleMinutes !== (s.idleMinutes ? String(s.idleMinutes) : '') || ips.join('\n') !== s.ipAllow.join('\n') ||
    d.googleLogin !== (s.googleLogin ?? true) || d.microsoftLogin !== (s.microsoftLogin ?? true);
  const logins = LOGINS.filter((l) => (s.loginsConfigured ?? []).includes(l.key));
  const covered = s.members - s.withoutMfa.length;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      let grace: string | undefined = s.mfaGraceUntil ?? undefined;
      if (d.requireMfa && d.graceDays !== '') {
        const at = new Date();
        at.setDate(at.getDate() + Number(d.graceDays));
        grace = d.graceDays === '0' ? undefined : at.toISOString();
      }
      const saved = await saveWorkspaceSecurity({
        requireMfa: d.requireMfa,
        mfaGraceUntil: d.requireMfa ? grace : undefined,
        sessionHours: Number(d.sessionHours),
        idleMinutes: d.idleMinutes ? Number(d.idleMinutes) : undefined,
        ipAllow: ips,
        googleLogin: d.googleLogin,
        microsoftLogin: d.microsoftLogin,
      });
      setS(saved);
      setD(draftOf(saved));
      toast.success('Security policy saved.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function revokeAll() {
    try {
      await signOutEveryone();
      setConfirm(false);
      loaded.reload();
      toast.success('Everyone else has been signed out.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <Page
      title="Security policy"
      description="Rules for signing in to this workspace. They apply to everyone, owners included."
      actions={
        canEdit && (
          <Button onClick={() => void save()} disabled={!dirty || saving} loading={saving}>
            Save policy
          </Button>
        )
      }
    >
      <div className="max-w-3xl space-y-6">
        {!canEdit && <p className="text-sm text-muted-foreground">Only an owner can change the security policy.</p>}
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Section title="Two-step verification">
          <Card className="space-y-4 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">Require two-step verification</p>
                <p className="text-sm text-muted-foreground">
                  People without it can only reach their account settings until they turn it on. Single sign-on counts, since the identity
                  provider asks for its own second step.
                </p>
              </div>
              <Switch aria-label="Require two-step verification" checked={d.requireMfa} disabled={!canEdit}
                onCheckedChange={(v) => setD({ ...d, requireMfa: v, graceDays: v && !s.requireMfa ? '14' : '' })} />
            </div>
            {d.requireMfa && (
              <Field id="mfa-grace" label="Required from"
                hint={s.mfaGraceUntil && d.graceDays === '' ? `Currently required from ${dateText(s.mfaGraceUntil)}.` : s.requireMfa && d.graceDays === '' ? 'Required now.' : undefined}>
                <Dropdown id="mfa-grace" aria-label="Required from" value={d.graceDays} disabled={!canEdit}
                  options={[{ value: '', label: 'Keep as it is' }, ...GRACE]} onChange={(v) => setD({ ...d, graceDays: v })} />
              </Field>
            )}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">
                  {covered} of {s.members} people have it on
                </p>
                <Badge variant={s.withoutMfa.length === 0 ? 'success' : 'warning'}>
                  {s.withoutMfa.length === 0 ? 'Everyone' : `${s.withoutMfa.length} without`}
                </Badge>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${covered} of ${s.members} people have two-step verification`}>
                <div className="h-full rounded-full bg-success" style={{ width: `${s.members ? (covered / s.members) * 100 : 0}%` }} />
              </div>
              {s.withoutMfa.length > 0 && (
                <ul className="mt-3 divide-y divide-border rounded-md border border-border">
                  {s.withoutMfa.map((m) => (
                    <li key={m.membershipId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <Link href={`/people/${m.membershipId}`} className="font-medium text-foreground hover:underline">
                        {m.name}
                      </Link>
                      <span className="truncate text-muted-foreground">{m.email}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </Section>

        <Section title="Sessions">
          <Card className="grid gap-4 p-4 sm:grid-cols-2">
            <Field id="session-hours" label="Sign people out after" hint="However active they are.">
              <Dropdown id="session-hours" aria-label="Sign people out after" value={d.sessionHours} disabled={!canEdit}
                options={SESSION_HOURS.some((o) => o.value === d.sessionHours) ? SESSION_HOURS : [{ value: d.sessionHours, label: `${d.sessionHours} hours` }, ...SESSION_HOURS]}
                onChange={(v) => setD({ ...d, sessionHours: v })} />
            </Field>
            <Field id="idle" label="Idle sign-out" hint="When nothing has been done for this long.">
              <Dropdown id="idle" aria-label="Idle sign-out" value={d.idleMinutes} disabled={!canEdit}
                options={IDLE.some((o) => o.value === d.idleMinutes) ? IDLE : [{ value: d.idleMinutes, label: `After ${d.idleMinutes} minutes` }, ...IDLE]}
                onChange={(v) => setD({ ...d, idleMinutes: v })} />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3 sm:col-span-2">
              <div>
                <p className="text-sm font-medium text-foreground">Sign out everyone</p>
                <p className="text-sm text-muted-foreground">
                  Ends every session in this workspace except yours, for example after a lost laptop.
                  {s.sessionsRevokedAt && ` Last done ${dateText(s.sessionsRevokedAt)}.`}
                </p>
              </div>
              {canEdit && (
                <Button variant="danger" onClick={() => setConfirm(true)}>
                  Sign out everyone
                </Button>
              )}
            </div>
          </Card>
        </Section>

        {logins.length > 0 && (
          <Section title="Google and Microsoft sign-in"
            description="People can sign in with a Google or Microsoft account they have linked to their Company Brain account. Turn a button off to stop it opening this workspace.">
            <Card className="space-y-4 p-4">
              {logins.map((l) => (
                <div key={l.key} className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-foreground">Allow {l.label} sign-in</p>
                    <p className="text-sm text-muted-foreground">
                      When off, people who signed in with {l.label} have to use their password or single sign-on to open this workspace.
                    </p>
                  </div>
                  <Switch aria-label={`Allow ${l.label} sign-in`} checked={d[l.field]} disabled={!canEdit}
                    onCheckedChange={(v) => setD({ ...d, [l.field]: v })} />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">A workspace that requires single sign-on can&apos;t be opened with these buttons either way.</p>
            </Card>
          </Section>
        )}

        <Section title="IP allow list" description="Only these addresses can sign in or use the workspace. Leave it empty to allow any address.">
          <Card className="space-y-3 p-4">
            <Field id="ip-list" label="Addresses and ranges" hint="One per line, such as 203.0.113.7 or 203.0.113.0/24.">
              <Textarea id="ip-list" rows={5} value={d.ipText} disabled={!canEdit} className="font-mono"
                onChange={(e) => setD({ ...d, ipText: e.target.value })} placeholder="203.0.113.0/24" />
            </Field>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>
                Your address now: <span className="font-mono text-foreground">{s.yourIp}</span>
              </span>
              {canEdit && !ips.includes(s.yourIp) && (
                <Button size="sm" variant="outline" onClick={() => setD({ ...d, ipText: [...ips, s.yourIp].join('\n') })}>
                  Add my address
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              A list without your own address can&apos;t be saved, so you can&apos;t lock yourself out. If the office address changes, Company Brain
              support can clear the list for an owner.
            </p>
          </Card>
        </Section>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign out everyone?</DialogTitle>
            <DialogDescription>
              Everyone in this workspace except you is signed out straight away and has to sign in again. Nothing they were doing is lost
              except unsaved typing.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void revokeAll()}>
              Sign out everyone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
