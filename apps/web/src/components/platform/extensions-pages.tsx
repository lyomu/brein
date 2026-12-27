'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  FormRow,
  Input,
  List,
  ListRow,
  Page,
  Section,
  StatGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { cents, dateTime, people, platform } from '@/lib/platform';
import { extensions, monthName, percent, type LicenceRecorded } from '@/lib/platform-extensions';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

/** Runs a change, says so, and loads the page again. */
function useChange(reload: () => Promise<void>) {
  return (done: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(done);
    await reload();
  };
}

// ---- Revenue ---------------------------------------------------------------------------------------

/** Monthly recurring revenue, churn and trial conversion. Figures come from the payment provider's events. */
export function RevenuePage() {
  const { data, error, reload } = useLoad(async () => {
    const [revenue, plans] = await Promise.all([extensions.revenue(12), platform.plans()]);
    return { ...revenue, names: new Map(plans.map((p) => [p.key, p.name])) };
  });

  return (
    <Page title="Revenue" description="Monthly recurring revenue by plan, with churn and trial conversion for the last 12 months.">
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <div className="space-y-8">
          <StatGroup
            stats={[
              { label: 'A month', value: cents(data.mrrCents), sub: 'Active and past-due subscriptions' },
              { label: 'Subscriptions', value: data.subscriptions },
              { label: 'On trial', value: data.trials },
            ]}
          />
          <Section title="By plan">
            {data.plans.length === 0 ? (
              <EmptyState title="No workspaces yet" description="Plans appear here once a workspace is on one." />
            ) : (
              <Table stack aria-label="Revenue by plan">
                <TableHeader>
                  <TableRow>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Subscriptions</TableHead>
                    <TableHead className="text-right">Seats</TableHead>
                    <TableHead className="text-right">On trial</TableHead>
                    <TableHead className="text-right">A month</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.plans.map((p) => (
                    <TableRow key={p.plan}>
                      <TableCell>{data.names.get(p.plan) ?? p.plan}</TableCell>
                      <TableCell className="text-right">{p.subscriptions}</TableCell>
                      <TableCell className="text-right">{p.seats}</TableCell>
                      <TableCell className="text-right">{p.trials}</TableCell>
                      <TableCell className="text-right">{cents(p.mrrCents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
          <Section
            title="By month"
            description={
              data.historySince
                ? `Revenue is saved daily from ${shortDate(data.historySince)}, so earlier months show a dash. Churn is cancellations against subscriptions at the start of the month; conversion is the share of that month’s new workspaces that have subscribed.`
                : 'Revenue is saved daily from today.'
            }
          >
            <Table stack aria-label="Revenue by month">
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">A month</TableHead>
                  <TableHead className="text-right">New</TableHead>
                  <TableHead className="text-right">Cancelled</TableHead>
                  <TableHead className="text-right">Churn</TableHead>
                  <TableHead className="text-right">New workspaces</TableHead>
                  <TableHead className="text-right">Subscribed</TableHead>
                  <TableHead className="text-right">Conversion</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.months.map((m) => (
                  <TableRow key={m.month}>
                    <TableCell>{monthName(m.month)}</TableCell>
                    <TableCell className="text-right">{m.mrrCents == null ? '—' : cents(m.mrrCents)}</TableCell>
                    <TableCell className="text-right">{m.newSubscriptions}</TableCell>
                    <TableCell className="text-right">{m.cancellations}</TableCell>
                    <TableCell className="text-right">{percent(m.churnRate)}</TableCell>
                    <TableCell className="text-right">{m.newWorkspaces}</TableCell>
                    <TableCell className="text-right">{m.converted}</TableCell>
                    <TableCell className="text-right">{percent(m.conversionRate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </div>
      )}
    </Page>
  );
}

// ---- Licences, installs and releases (our cloud) ---------------------------------------------------

/** Licences issued by the offline tool, the installs that check in with them, and the releases they hear about. */
export function InstallsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(async () => {
    const [licences, installs, releases] = await Promise.all([extensions.licences(), extensions.installs(), extensions.releases()]);
    return { licences, installs, releases };
  });
  const change = useChange(reload);
  const [action, setAction] = useState<StaffAction | null>(null);
  const [licence, setLicence] = useState('');
  const [notes, setNotes] = useState('');
  const [recorded, setRecorded] = useState<LicenceRecorded | null>(null);
  const [version, setVersion] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');

  return (
    <Page title="Installs" description="Self-hosted licences, the installs that check in, and the releases they are told about.">
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <div className="space-y-8">
          <Section
            title="Licences"
            description="Sign licences with the offline tool; the signing key never comes here. Recording one gives the customer a check-in token."
          >
            {may('BILLING_MANAGE') && (
              <form
                className="mb-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = licence.trim();
                  setAction({
                    title: 'Record a licence',
                    description: 'Its customer, seats and end date are read from the signed licence.',
                    confirmLabel: 'Record licence',
                    run: change('Licence recorded.', async (reason) => {
                      setRecorded(await extensions.recordLicence(text, notes.trim(), reason));
                      setLicence('');
                      setNotes('');
                    }),
                  });
                }}
              >
                <Field id="licence-text" label="Licence" hint="The whole licence, as the offline tool printed it.">
                  <Textarea id="licence-text" required rows={2} spellCheck={false} aria-describedby="licence-text-hint" value={licence} onChange={(e) => setLicence(e.target.value)} />
                </Field>
                <FormRow>
                  <Field id="licence-notes" label="Notes" className="flex-1">
                    <Input id="licence-notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </Field>
                  <Button type="submit" disabled={!licence.trim()}>
                    Record licence
                  </Button>
                </FormRow>
              </form>
            )}
            {recorded && (
              <div role="status" className="mb-4 space-y-2 rounded-md border border-border bg-secondary p-4 text-sm">
                <p className="font-medium text-foreground">Check-in token for {recorded.licence.customer}</p>
                <p className="text-body">Shown once. Send it to the customer with their licence; their install uses it to check in.</p>
                <code className="block break-all rounded bg-background p-2 font-mono text-foreground">{recorded.checkInToken}</code>
                <Button size="sm" variant="secondary" onClick={() => setRecorded(null)}>
                  Done
                </Button>
              </div>
            )}
            {data.licences.length === 0 ? (
              <EmptyState title="No licences yet" description="Licences recorded here appear with their installs." />
            ) : (
              <List aria-label="Licences">
                {data.licences.map((l) => (
                  <ListRow
                    key={l.id}
                    title={l.customer}
                    detail={[
                      l.seats == null ? 'Any number of people' : people(l.seats),
                      `until ${shortDate(l.expiresAt)}`,
                      l.notes,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    meta={
                      <>
                        {l.retiredAt ? <Badge variant="neutral">Retired</Badge> : <Badge variant="success">In use</Badge>}
                        <span>{l.installs === 1 ? '1 install' : `${l.installs} installs`}</span>
                        <span>{l.lastSeen ? `Seen ${dateTime(l.lastSeen)}` : 'Never checked in'}</span>
                      </>
                    }
                    actions={
                      may('BILLING_MANAGE') &&
                      !l.retiredAt && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Retire the licence for ${l.customer}`}
                          onClick={() =>
                            setAction({
                              title: `Retire the licence for ${l.customer}`,
                              description: 'Its installs’ check-ins are refused from now on. The install itself keeps working until the licence ends.',
                              confirmLabel: 'Retire',
                              danger: true,
                              run: change('Licence retired.', (reason) => extensions.retireLicence(l.id, reason)),
                            })
                          }
                        >
                          Retire
                        </Button>
                      )
                    }
                  />
                ))}
              </List>
            )}
          </Section>

          <Section title="Installs" description="Only what an install sends: its version and how many workspaces and people it has.">
            {data.installs.length === 0 ? (
              <EmptyState title="No installs have checked in" description="Check-in is off on an install until its owner turns it on." />
            ) : (
              <Table stack aria-label="Installs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Install</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead className="text-right">Workspaces</TableHead>
                    <TableHead className="text-right">People</TableHead>
                    <TableHead>Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.installs.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>{i.customer}</TableCell>
                      <TableCell className="font-mono text-xs">{i.installId.slice(0, 8)}</TableCell>
                      <TableCell>{i.version}</TableCell>
                      <TableCell className="text-right">{i.workspaces}</TableCell>
                      <TableCell className="text-right">{i.people}</TableCell>
                      <TableCell>{dateTime(i.lastSeen)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          <Section title="Releases" description="The newest release is what installs are told about when they check in.">
            {may('STAFF_MANAGE') && (
              <form
                className="mb-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = version.trim();
                  const n = releaseNotes.trim();
                  setAction({
                    title: `Publish ${v}`,
                    description: 'Installs that check in are told about it from now on.',
                    confirmLabel: 'Publish',
                    run: change('Release published.', async (reason) => {
                      await extensions.publishRelease(v, n, reason);
                      setVersion('');
                      setReleaseNotes('');
                    }),
                  });
                }}
              >
                <Field id="release-version" label="Version" className="w-40">
                  <Input id="release-version" required placeholder="1.4.0" value={version} onChange={(e) => setVersion(e.target.value)} />
                </Field>
                <Field id="release-notes" label="Upgrade notes">
                  <Textarea id="release-notes" required rows={3} maxLength={5000} value={releaseNotes} onChange={(e) => setReleaseNotes(e.target.value)} />
                </Field>
                <Button type="submit" disabled={!version.trim() || !releaseNotes.trim()}>
                  Publish release
                </Button>
              </form>
            )}
            {data.releases.length === 0 ? (
              <EmptyState title="No releases published" description="Installs hear about a release once it is published here." />
            ) : (
              <List aria-label="Releases">
                {data.releases.map((r) => (
                  <ListRow key={r.version} title={r.version} detail={r.notes} meta={`${r.publishedBy}, ${shortDate(r.publishedAt)}`} />
                ))}
              </List>
            )}
          </Section>
        </div>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

// ---- This install (self-hosted) --------------------------------------------------------------------

const licenceStates: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  valid: { label: 'Valid', variant: 'success' },
  grace: { label: 'Ended, in grace period', variant: 'warning' },
  expired: { label: 'Expired', variant: 'danger' },
  missing: { label: 'Missing', variant: 'danger' },
  invalid: { label: 'Not valid', variant: 'danger' },
  not_required: { label: 'Not needed', variant: 'neutral' },
};

/** A self-hosted install's licence, version and optional check-in with the vendor. */
export function InstallPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => extensions.install());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  if (!data) {
    return (
      <Page title="This install">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const l = data.licence;
  const state = licenceStates[l.state] ?? { label: l.state, variant: 'neutral' as const };

  return (
    <Page title="This install" description="Its licence, its version, and whether it checks in with your vendor.">
      <div className="space-y-8">
        <StatGroup
          stats={[
            { label: 'Version', value: data.version },
            { label: 'People', value: l.seats == null ? l.seatsUsed : `${l.seatsUsed} of ${l.seats}`, sub: 'Counted against the licence' },
            { label: 'Licence ends', value: l.expiresAt ? shortDate(l.expiresAt) : '—' },
          ]}
        />
        <Section title="Licence">
          <List aria-label="Licence">
            <ListRow title={l.customer ?? 'No customer named'} detail="New people can’t be added once the licence has ended. Everyone already here keeps working." meta={<Badge variant={state.variant}>{state.label}</Badge>} />
          </List>
        </Section>
        <Section
          title="Check-in"
          description="Once a day the install sends your vendor its version and how many workspaces and people it has. Nothing else leaves the install."
          actions={
            data.checkInOn &&
            may('STAFF_MANAGE') && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setFailed(null);
                  try {
                    const after = await extensions.checkInNow();
                    if (after.lastError) setFailed(after.lastError);
                    else toast.success('Checked in.');
                    await reload();
                  } catch (e) {
                    setFailed(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Checking in…' : 'Check in now'}
              </Button>
            )
          }
        >
          <FormError message={failed} />
          {!data.checkInOn ? (
            <EmptyState title="Check-in is off" description="Set INSTALL_CHECK_IN_URL and INSTALL_CHECK_IN_TOKEN, from your vendor, to turn it on." />
          ) : (
            <List aria-label="Check-in">
              <ListRow
                title={`Sends to ${data.checkInTo}`}
                detail={`Install ${data.installId}`}
                meta={
                  <>
                    {data.lastError ? <Badge variant="warning">Last try failed</Badge> : data.lastOkAt ? <Badge variant="success">Working</Badge> : <Badge variant="neutral">Not tried yet</Badge>}
                    <span>{data.lastOkAt ? `Last checked in ${dateTime(data.lastOkAt)}` : 'Never checked in'}</span>
                  </>
                }
              />
              {data.lastError && <ListRow title="Last error" detail={data.lastError} meta={data.lastAttemptAt ? dateTime(data.lastAttemptAt) : undefined} />}
            </List>
          )}
        </Section>
        <Section title="Updates">
          {!data.latestVersion ? (
            <EmptyState title="Nothing heard yet" description="The newest release appears here after a check-in." />
          ) : (
            <List aria-label="Updates">
              <ListRow
                title={data.upToDate ? `Up to date on ${data.version}` : `${data.latestVersion} is available`}
                detail={data.latestNotes ?? undefined}
                meta={<Badge variant={data.upToDate ? 'success' : 'info'}>{data.upToDate ? 'Up to date' : 'Upgrade available'}</Badge>}
              />
            </List>
          )}
        </Section>
      </div>
    </Page>
  );
}

// ---- Custom domains (a workspace tab) ----------------------------------------------------------------

const domainStates: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  pending: { label: 'Waiting for DNS', variant: 'warning' },
  verified: { label: 'Verified', variant: 'success' },
  failed: { label: 'Not verified', variant: 'danger' },
};

/** A workspace's own domains, up to proving it owns them. Using one for sign-in and links comes with production hosting. */
export function DomainsTab({ id, name, ask }: { id: string; name: string; ask: (a: StaffAction) => void }) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => extensions.domains(id), [id]);
  const change = useChange(reload);
  const [domain, setDomain] = useState('');
  const [checking, setChecking] = useState<string | null>(null);
  const manage = may('WORKSPACE_MANAGE');

  if (!data) return <LoadState error={error} retry={reload} />;

  return (
    <Section
      title="Custom domains"
      description="A domain is verified once its TXT record carries the token below. Pending ones are checked every hour for a week. Certificates and sign-in on the domain come later."
    >
      {manage && (
        <form
          className="mb-4"
          onSubmit={(e) => {
            e.preventDefault();
            const d = domain.trim();
            ask({
              title: `Add ${d} to ${name}`,
              description: 'The workspace’s admins are told, and get a DNS record to publish.',
              confirmLabel: 'Add domain',
              run: change('Domain added.', async (reason) => {
                await extensions.addDomain(id, d, reason);
                setDomain('');
              }),
            });
          }}
        >
          <FormRow>
            <Field id="domain-name" label="Domain" className="flex-1">
              <Input id="domain-name" required placeholder="intranet.example.com" autoComplete="off" spellCheck={false} value={domain} onChange={(e) => setDomain(e.target.value)} />
            </Field>
            <Button type="submit" disabled={!domain.trim()}>
              Add domain
            </Button>
          </FormRow>
        </form>
      )}
      {data.length === 0 ? (
        <EmptyState title="No custom domains" description="The workspace uses its address on our domain." />
      ) : (
        <List aria-label="Custom domains">
          {data.map((d) => {
            const s = domainStates[d.status] ?? { label: d.status, variant: 'warning' as const };
            return (
              <ListRow
                key={d.id}
                title={d.domain}
                detail={
                  <span className="block space-y-1">
                    <span className="block">
                      TXT <code className="font-mono">{d.recordName}</code> = <code className="break-all font-mono">{d.recordValue}</code>
                    </span>
                    {d.lastError && <span className="block text-muted-foreground">{d.lastError}</span>}
                  </span>
                }
                meta={
                  <>
                    <Badge variant={s.variant}>{s.label}</Badge>
                    <span>{d.lastCheckedAt ? `Checked ${dateTime(d.lastCheckedAt)}` : 'Not checked yet'}</span>
                  </>
                }
                actions={
                  manage && (
                    <span className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={checking === d.id}
                        aria-label={`Check ${d.domain} now`}
                        onClick={async () => {
                          setChecking(d.id);
                          try {
                            const after = await extensions.checkDomain(id, d.id);
                            if (after.status === 'verified') toast.success(`${d.domain} is verified.`);
                            else toast.info(after.lastError ?? 'Not verified yet.');
                            await reload();
                          } catch (e) {
                            toast.error(errorMessage(e));
                          } finally {
                            setChecking(null);
                          }
                        }}
                      >
                        {checking === d.id ? 'Checking…' : 'Check now'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${d.domain}`}
                        onClick={() =>
                          ask({
                            title: `Remove ${d.domain}`,
                            description: 'The workspace’s admins are told. Adding it again needs a new DNS record.',
                            confirmLabel: 'Remove',
                            danger: true,
                            run: change('Domain removed.', (reason) => extensions.removeDomain(id, d.id, reason)),
                          })
                        }
                      >
                        Remove
                      </Button>
                    </span>
                  )
                }
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}
