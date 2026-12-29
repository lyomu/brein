'use client';

import Link from '@/lib/nav';
import { useEffect, useState } from 'react';
import {
  Button,
  Field,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { client, errorMessage, unwrap, type Department, type Location, type Team } from '@/lib/api';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  employmentStatusLabel,
  employmentTypeLabel,
  type JobChange,
  type Organisation,
  type PersonCard,
  longDate,
  type PersonProfile,
} from '@/lib/people';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';
import { NONE } from './profile-dialog';

const fromSelect = (v: string) => (v === NONE ? null : v);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

/** The Job tab: where someone sits, who they report to, who reports to them, and their employment details when allowed. */
export function JobTab({ profile, onChanged }: { profile: PersonProfile; onChanged: (p: PersonProfile) => void }) {
  const [open, setOpen] = useState(false);
  const c = profile.card;
  return (
    <div className="space-y-6">
      <section aria-labelledby="job-heading" className="rounded-lg border border-border bg-card p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="job-heading" className="text-section font-semibold text-foreground">Job</h2>
          {(profile.canEditJob || profile.self) && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              <Icon name="edit" size={16} /> Change job
            </Button>
          )}
        </div>
        <dl className="divide-y divide-border">
          <Row label="Title">{c.jobTitle ?? '—'}</Row>
          <Row label="Organisation">{c.organisationName ?? '—'}</Row>
          <Row label="Department">
            {c.departmentId ? <Link className="text-primary hover:underline" href={`/people/departments/${c.departmentId}`}>{c.departmentName}</Link> : '—'}
          </Row>
          <Row label="Team">
            {c.teamId ? <Link className="text-primary hover:underline" href={`/people/teams/${c.teamId}`}>{c.teamName}</Link> : '—'}
          </Row>
          <Row label="Manager">
            {profile.manager ? (
              <Link href={`/people/${profile.manager.membershipId}`} className="inline-flex items-center gap-2 text-primary hover:underline">
                <PersonAvatar membershipId={profile.manager.membershipId} name={profile.manager.name} photoFileId={profile.manager.photoFileId} size="sm" presence={false} />
                {profile.manager.name}
              </Link>
            ) : '—'}
          </Row>
          <Row label="Location">{c.locationName ?? '—'}</Row>
          <Row label="Start date">{longDate(profile.startDate) ?? '—'}</Row>
        </dl>
      </section>

      {profile.employment && (
        <section aria-labelledby="employment-heading" className="rounded-lg border border-border bg-card p-4">
          <h2 id="employment-heading" className="mb-1 text-section font-semibold text-foreground">Employment</h2>
          <p className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
            <Icon name="lock" size={14} /> Only {profile.self ? 'you' : c.name.split(' ')[0]}, their managers and HR see this.
          </p>
          <dl className="divide-y divide-border">
            <Row label="Employment type">{employmentTypeLabel(profile.employment.employmentType)}</Row>
            <Row label="Status">{employmentStatusLabel(profile.employment.employmentStatus)}</Row>
            <Row label="Employee number">{profile.employment.employeeNumber ?? '—'}</Row>
          </dl>
        </section>
      )}

      <section aria-labelledby="reports-heading" className="rounded-lg border border-border bg-card p-4">
        <h2 id="reports-heading" className="mb-2 text-section font-semibold text-foreground">
          Direct reports <span className="font-normal text-muted-foreground">{profile.reports.length}</span>
        </h2>
        {profile.reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody reports to {profile.self ? 'you' : c.name.split(' ')[0]}.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {profile.reports.map((r) => (
              <li key={r.membershipId}>
                <Link href={`/people/${r.membershipId}`} className="flex items-center gap-2 rounded-md p-2 hover:bg-secondary">
                  <PersonAvatar membershipId={r.membershipId} name={r.name} photoFileId={r.photoFileId} size="md" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{r.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.jobTitle ?? ''}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open && <ChangeJobSheet profile={profile} onClose={() => setOpen(false)} onSaved={(p) => { setOpen(false); onChanged(p); }} />}
    </div>
  );
}

function Choice({ id, label, value, onChange, options, disabled, hint }: {
  id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean; hint?: string;
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** "Change job" in a side panel: the new job, the date it took effect and a note for the history. */
export function ChangeJobSheet({ profile, onClose, onSaved }: { profile: PersonProfile; onClose: () => void; onSaved: (p: PersonProfile) => void }) {
  const c = profile.card;
  const full = profile.canEditJob;
  const orgs = useData<Organisation[]>('organisations', () => unwrap(client.GET('/api/v1/organisations')), []);
  const departments = useData<Department[]>('departments', () => unwrap(client.GET('/api/v1/departments')), []);
  const teams = useData<Team[]>('teams', () => unwrap(client.GET('/api/v1/teams')), []);
  const locations = useData<Location[]>('locations', () => unwrap(client.GET('/api/v1/locations')), []);
  const people = useData<PersonCard[]>('people-all', () => unwrap(client.GET('/api/v1/people')), []);
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    jobTitle: c.jobTitle ?? '',
    organisationId: c.organisationId ?? NONE,
    departmentId: c.departmentId ?? NONE,
    teamId: c.teamId ?? NONE,
    managerId: c.managerId ?? NONE,
    locationId: c.locationId ?? NONE,
    startDate: profile.startDate ?? '',
    employmentType: profile.employment?.employmentType ?? NONE,
    employmentStatus: profile.employment?.employmentStatus ?? 'active',
    employeeNumber: profile.employment?.employeeNumber ?? '',
    effectiveOn: today,
    note: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  // A department decides the organisation.
  useEffect(() => {
    const d = departments.data?.find((x) => x.id === form.departmentId);
    if (d && d.organisationId !== form.organisationId) setForm((f) => ({ ...f, organisationId: d.organisationId }));
  }, [form.departmentId, form.organisationId, departments.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: JobChange = {
      jobTitle: form.jobTitle.trim() || null,
      organisationId: fromSelect(form.organisationId),
      departmentId: fromSelect(form.departmentId),
      teamId: fromSelect(form.teamId),
      managerId: fromSelect(form.managerId),
      locationId: fromSelect(form.locationId),
      startDate: form.startDate || null,
      employmentType: fromSelect(form.employmentType),
      employmentStatus: form.employmentStatus,
      employeeNumber: form.employeeNumber.trim() || null,
      effectiveOn: form.effectiveOn || null,
      note: form.note.trim() || null,
    };
    try {
      const saved = await unwrap(client.PUT('/api/v1/people/{membershipId}/job', { params: { path: { membershipId: c.membershipId } }, body }));
      toast.success('Job updated');
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const locked = full ? undefined : 'Ask an admin to change this.';
  const teamOptions = (teams.data ?? []).filter((t) => form.departmentId === NONE || t.departmentId === form.departmentId);
  const managers = (people.data ?? []).filter((p) => p.membershipId !== c.membershipId);

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-md">
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Change {profile.self ? 'your' : `${c.name}’s`} job</SheetTitle>
            <SheetDescription>The change goes into their history from the date you pick.</SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <Field id="job-title" label="Job title">
              <Input id="job-title" maxLength={120} value={form.jobTitle} onChange={(e) => set('jobTitle')(e.target.value)} />
            </Field>
            <Choice id="job-org" label="Organisation" value={form.organisationId} onChange={set('organisationId')} disabled={!full} hint={locked}
              options={[{ value: NONE, label: 'Primary organisation' }, ...(orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }))]} />
            <Choice id="job-department" label="Department" value={form.departmentId} onChange={set('departmentId')} disabled={!full} hint={locked}
              options={[{ value: NONE, label: 'No department' }, ...(departments.data ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
            <Choice id="job-team" label="Team" value={form.teamId} onChange={set('teamId')} disabled={!full} hint={locked}
              options={[{ value: NONE, label: 'No team' }, ...teamOptions.map((t) => ({ value: t.id, label: t.name }))]} />
            <Field id="job-manager" label="Manager" hint={locked}>
              <PersonSelect id="job-manager" value={form.managerId === NONE ? '' : form.managerId} onChange={(v) => set('managerId')(v || NONE)} disabled={!full}
                people={managers.map((p) => ({ membershipId: p.membershipId, name: p.name }))} noneLabel="Nobody" />
            </Field>
            <Choice id="job-location" label="Location" value={form.locationId} onChange={set('locationId')}
              options={[{ value: NONE, label: 'No location' }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
            <Field id="job-start" label="Start date" hint={locked}>
              <Input id="job-start" type="date" value={form.startDate} disabled={!full} onChange={(e) => set('startDate')(e.target.value)} />
            </Field>
            {profile.canEditRecords && (
              <fieldset className="space-y-4 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-medium text-foreground">Employment (HR only)</legend>
                <Choice id="job-type" label="Employment type" value={form.employmentType} onChange={set('employmentType')}
                  options={[{ value: NONE, label: 'Not set' }, ...EMPLOYMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))]} />
                <Choice id="job-status" label="Status" value={form.employmentStatus} onChange={set('employmentStatus')}
                  options={EMPLOYMENT_STATUSES.map((t) => ({ value: t.value, label: t.label }))} />
                <Field id="job-number" label="Employee number">
                  <Input id="job-number" maxLength={40} value={form.employeeNumber} onChange={(e) => set('employeeNumber')(e.target.value)} />
                </Field>
              </fieldset>
            )}
            <Field id="job-effective" label="Effective from" hint="Today, or an earlier date if it already happened.">
              <Input id="job-effective" type="date" max={today} value={form.effectiveOn} onChange={(e) => set('effectiveOn')(e.target.value)} />
            </Field>
            <Field id="job-note" label="Note (optional)" hint="Kept with the change. Only they, their managers and HR see it.">
              <Textarea id="job-note" maxLength={500} rows={3} value={form.note} onChange={(e) => set('note')(e.target.value)} />
            </Field>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save change'}</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
