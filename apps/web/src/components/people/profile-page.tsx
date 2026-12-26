'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Icon,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { EquipmentSection } from '@/components/operations/equipment-section';
import { RecordFiles } from '@/components/records/record-files';
import { PageContainer } from '@/components/shell/page-header';
import { client, errorMessage, unwrap } from '@/lib/api';
import { openDm } from '@/lib/chat';
import { shortDate } from '@/lib/dates';
import { addFile } from '@/lib/files';
import {
  CHANGE_LABELS,
  employmentStatusLabel,
  employmentTypeLabel,
  localTime,
  longDate,
  type JobSnapshot,
  type PersonProfile,
  type PersonWorkSummary,
  type ProfileTab,
} from '@/lib/people';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { JobTab } from './job-panel';
import { PersonAvatar } from './person-avatar';
import { SkillsEditor } from './skills-editor';

const TAB_LABELS: Record<ProfileTab, string> = { about: 'About', job: 'Job', work: 'Work', documents: 'Documents', history: 'History' };

/** A person's profile page, in the style of BambooHR: a header with how to reach them, and tabs for the rest. */
export function ProfilePage({ membershipId, initialTab }: { membershipId: string; initialTab: ProfileTab }) {
  const loaded = useData<PersonProfile | null>(`person-${membershipId}`, () =>
    unwrap(client.GET('/api/v1/people/{membershipId}', { params: { path: { membershipId } } })), null);
  const [override, setOverride] = useState<PersonProfile | null>(null);
  const profile = override ?? loaded.data;
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const manager = can(useMe(), 'org.manage');

  function choose(t: string) {
    const next = t as ProfileTab;
    setTab(next);
    const url = next === 'about' ? window.location.pathname : `${window.location.pathname}?tab=${next}`;
    window.history.replaceState(window.history.state, '', url);
  }

  if (loaded.error && !profile) {
    return (
      <PageContainer>
        <EmptyState icon="person_off" title="We couldn’t open this profile" description={loaded.error} />
      </PageContainer>
    );
  }
  if (!profile) return <PageContainer><p className="text-sm text-muted-foreground">Loading…</p></PageContainer>;

  const tabs: ProfileTab[] = ['about', 'job', 'work', ...(profile.canSeeRecords ? (['documents'] as const) : []), 'history'];
  const active = tabs.includes(tab) ? tab : 'about';

  return (
    <PageContainer>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
        <Link href="/people/directory" className="hover:underline">Directory</Link>
        <span aria-hidden> / </span>
        <span className="text-foreground">{profile.card.name}</span>
      </nav>
      <ProfileHeader profile={profile} onChanged={setOverride} />
      <Tabs value={active} onValueChange={choose} className="mt-6">
        <TabsList className="overflow-x-auto">
          {tabs.map((t) => <TabsTrigger key={t} value={t}>{TAB_LABELS[t]}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="about" className="pt-4"><AboutTab profile={profile} onChanged={setOverride} /></TabsContent>
        <TabsContent value="job" className="space-y-8 pt-4">
          <JobTab profile={profile} onChanged={setOverride} />
          {(profile.self || manager) && <EquipmentSection personId={membershipId} />}
        </TabsContent>
        <TabsContent value="work" className="pt-4"><WorkTab membershipId={membershipId} self={profile.self} /></TabsContent>
        {profile.canSeeRecords && (
          <TabsContent value="documents" className="pt-4">
            <p className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
              <Icon name="lock" size={14} /> Contracts and records. Only {profile.self ? 'you' : profile.card.name.split(' ')[0]}, their managers and HR see these; only HR adds or removes them.
            </p>
            <RecordFiles type="person" id={membershipId} canEdit={profile.canEditRecords} title="Documents" />
          </TabsContent>
        )}
        <TabsContent value="history" className="pt-4"><HistoryTab membershipId={membershipId} /></TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function ProfileHeader({ profile, onChanged }: { profile: PersonProfile; onChanged: (p: PersonProfile) => void }) {
  const router = useRouter();
  const c = profile.card;
  const photoInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const time = localTime(c.timeZone);
  const back = profile.awayUntil ? shortDate(nextDay(profile.awayUntil)) : null;

  async function changePhoto(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const stored = await addFile('person_photo', c.membershipId, file);
      onChanged(await unwrap(client.PATCH('/api/v1/people/{membershipId}', { params: { path: { membershipId: c.membershipId } }, body: { photoFileId: stored.id } })));
      toast.success('Photo updated');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      if (photoInput.current) photoInput.current.value = '';
    }
  }

  async function removePhoto() {
    try {
      onChanged(await unwrap(client.PATCH('/api/v1/people/{membershipId}', { params: { path: { membershipId: c.membershipId } }, body: { removePhoto: true } })));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function message() {
    try {
      const channel = await openDm(c.membershipId);
      router.push(`/communication/dms?c=${channel.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <header className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center">
      <div className="relative shrink-0">
        <PersonAvatar membershipId={c.membershipId} name={c.name} photoFileId={c.photoFileId} className="size-24 text-title" />
        {profile.canEditDetails && (
          <>
            <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" aria-label="Upload a photo"
              onChange={(e) => void changePhoto(e.target.files?.[0])} />
            <Button size="icon-sm" variant="secondary" className="absolute -right-1 -bottom-1 rounded-full" aria-label="Change photo" disabled={busy}
              onClick={() => photoInput.current?.click()}>
              <Icon name="photo_camera" size={16} />
            </Button>
          </>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="text-h1 font-semibold text-foreground">
          {c.name}
          {c.pronouns && <span className="ml-2 text-sm font-normal text-muted-foreground">({c.pronouns})</span>}
        </h1>
        <p className="text-sm text-body">{[c.jobTitle, c.departmentName].filter(Boolean).join(' · ') || 'No job title yet'}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {c.locationName && <span className="inline-flex items-center gap-1"><Icon name="location_on" size={14} /> {c.locationName}</span>}
          {time && <span className="inline-flex items-center gap-1"><Icon name="schedule" size={14} /> {time} local</span>}
          {profile.workingHours && <span className="inline-flex items-center gap-1"><Icon name="work_history" size={14} /> {profile.workingHours}</span>}
          {back && <Badge variant="warning"><Icon name="flight_takeoff" size={14} /> Out today · back {back}</Badge>}
          {profile.employment && profile.employment.employmentStatus !== 'active' && (
            <Badge variant="neutral">{employmentStatusLabel(profile.employment.employmentStatus)}</Badge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!profile.self && <Button size="sm" onClick={() => void message()}><Icon name="chat" size={16} /> Message</Button>}
        <Button size="sm" variant="secondary" asChild><a href={`mailto:${c.email}`}><Icon name="mail" size={16} /> Email</a></Button>
        {profile.phone && <Button size="sm" variant="secondary" asChild><a href={`tel:${profile.phone.replace(/\s/g, '')}`}><Icon name="call" size={16} /> Call</a></Button>}
        {profile.canEditDetails && c.photoFileId && <Button size="sm" variant="ghost" onClick={() => void removePhoto()}>Remove photo</Button>}
      </div>
    </header>
  );
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function AboutTab({ profile, onChanged }: { profile: PersonProfile; onChanged: (p: PersonProfile) => void }) {
  const c = profile.card;
  const [editing, setEditing] = useState(false);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section aria-labelledby="bio-heading" className="rounded-lg border border-border bg-card p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 id="bio-heading" className="text-section font-semibold text-foreground">About</h2>
            {profile.canEditDetails && !editing && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> Edit</Button>
            )}
          </div>
          {editing ? (
            <DetailsForm profile={profile} onDone={(p) => { setEditing(false); if (p) onChanged(p); }} />
          ) : profile.bio ? (
            <p className="whitespace-pre-line text-sm text-body">{profile.bio}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{profile.self ? 'Say a little about yourself and what you work on.' : 'Nothing here yet.'}</p>
          )}
        </section>
        <section aria-labelledby="skills-heading" className="rounded-lg border border-border bg-card p-4">
          <h2 id="skills-heading" className="mb-2 text-section font-semibold text-foreground">Skills</h2>
          <SkillsEditor membershipId={c.membershipId} skills={c.skills} editable={profile.canEditDetails}
            onSaved={(skills) => onChanged({ ...profile, card: { ...c, skills } })} />
        </section>
      </div>
      <aside className="space-y-6">
        <section aria-labelledby="contact-heading" className="rounded-lg border border-border bg-card p-4">
          <h2 id="contact-heading" className="mb-2 text-section font-semibold text-foreground">Contact</h2>
          <dl className="space-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Email</dt><dd><a className="text-primary hover:underline" href={`mailto:${c.email}`}>{c.email}</a></dd></div>
            <div><dt className="text-xs text-muted-foreground">Phone</dt><dd className="text-foreground">{profile.phone ?? '—'}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Location</dt><dd className="text-foreground">{c.locationName ?? '—'}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Time zone</dt><dd className="text-foreground">{c.timeZone ?? '—'}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Working hours</dt><dd className="text-foreground">{profile.workingHours ?? '—'}</dd></div>
          </dl>
        </section>
        {profile.teams.length > 0 && (
          <section aria-labelledby="teams-heading" className="rounded-lg border border-border bg-card p-4">
            <h2 id="teams-heading" className="mb-2 text-section font-semibold text-foreground">Teams</h2>
            <ul className="space-y-1 text-sm">
              {profile.teams.map((t) => (
                <li key={t.membershipId}><Link className="text-primary hover:underline" href={`/people/teams/${t.membershipId}`}>{t.name}</Link></li>
              ))}
            </ul>
          </section>
        )}
        {profile.self && (
          <p className="text-xs text-muted-foreground">
            Leave, reviews and one-to-ones are in <Link className="text-primary hover:underline" href="/operations/people/leave">Operations</Link>.
          </p>
        )}
      </aside>
    </div>
  );
}

/** Self-service details: phone, pronouns, working hours, time zone (only your own) and bio. */
function DetailsForm({ profile, onDone }: { profile: PersonProfile; onDone: (p: PersonProfile | null) => void }) {
  const [form, setForm] = useState({
    phone: profile.phone ?? '',
    pronouns: profile.card.pronouns ?? '',
    workingHours: profile.workingHours ?? '',
    timeZone: profile.card.timeZone ?? '',
    bio: profile.bio,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await unwrap(client.PATCH('/api/v1/people/{membershipId}', {
        params: { path: { membershipId: profile.card.membershipId } },
        body: { phone: form.phone, pronouns: form.pronouns, workingHours: form.workingHours, bio: form.bio, ...(profile.self ? { timeZone: form.timeZone } : {}) },
      }));
      toast.success('Profile saved');
      onDone(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="details-phone" label="Phone"><Input id="details-phone" type="tel" maxLength={40} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field id="details-pronouns" label="Pronouns"><Input id="details-pronouns" maxLength={40} placeholder="e.g. she/her" value={form.pronouns} onChange={(e) => setForm({ ...form, pronouns: e.target.value })} /></Field>
        <Field id="details-hours" label="Working hours"><Input id="details-hours" maxLength={80} placeholder="09:00–17:30, Mon–Fri" value={form.workingHours} onChange={(e) => setForm({ ...form, workingHours: e.target.value })} /></Field>
        {profile.self && (
          <Field id="details-zone" label="Time zone">
            <Input id="details-zone" list="details-zones" maxLength={64} value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })} />
            <datalist id="details-zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
          </Field>
        )}
      </div>
      <Field id="details-bio" label="Bio" hint={`${form.bio.length} / 2,000`}>
        <Textarea id="details-bio" rows={5} maxLength={2000} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
      </Field>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => onDone(null)}>Cancel</Button>
      </div>
    </form>
  );
}

const STATUS_LABEL: Record<string, string> = { planned: 'Planned', active: 'Active', paused: 'Paused', done: 'Done', cancelled: 'Cancelled',
  backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', in_review: 'In review' };

function WorkTab({ membershipId, self }: { membershipId: string; self: boolean }) {
  const work = useData<PersonWorkSummary>(`person-work-${membershipId}`, () =>
    unwrap(client.GET('/api/v1/people/{membershipId}/work', { params: { path: { membershipId } } })), { projects: [], tasks: [] });
  if (work.error) return <p role="alert" className="text-sm text-destructive">{work.error}</p>;
  if (!work.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="projects-heading" className="rounded-lg border border-border bg-card p-4">
        <h2 id="projects-heading" className="mb-2 text-section font-semibold text-foreground">Projects</h2>
        {work.data.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects you can see.</p>
        ) : (
          <ul className="divide-y divide-border">
            {work.data.projects.map((p) => (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <Icon name={p.icon ?? 'deployed_code'} size={18} className="text-muted-foreground" />
                <Link href={`/work/projects/${p.id}`} className="min-w-0 flex-1 truncate text-sm text-foreground hover:underline">{p.name}</Link>
                {p.role === 'lead' && <Badge variant="info">Lead</Badge>}
                <span className="text-xs text-muted-foreground">{STATUS_LABEL[p.status] ?? p.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="tasks-heading" className="rounded-lg border border-border bg-card p-4">
        <h2 id="tasks-heading" className="mb-2 text-section font-semibold text-foreground">{self ? 'Your open tasks' : 'Open tasks'}</h2>
        {work.data.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open tasks you can see.</p>
        ) : (
          <ul className="divide-y divide-border">
            {work.data.tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-2">
                <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
                <Link href={`/work/tasks/${t.key}`} className="min-w-0 flex-1 truncate text-sm text-foreground hover:underline">{t.title}</Link>
                {t.dueDate && <span className="text-xs text-muted-foreground">{shortDate(t.dueDate)}</span>}
                <span className="text-xs text-muted-foreground">{STATUS_LABEL[t.status] ?? t.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function describe(h: JobSnapshot, field: string): string {
  switch (field) {
    case 'jobTitle': return h.jobTitle ?? 'No title';
    case 'departmentId': return h.departmentName ?? 'No department';
    case 'teamId': return h.teamName ?? 'No team';
    case 'managerId': return h.managerName ?? 'Nobody';
    case 'organisationId': return h.organisationName ?? '—';
    case 'employmentType': return employmentTypeLabel(h.employmentType);
    case 'employmentStatus': return employmentStatusLabel(h.employmentStatus);
    default: return '';
  }
}

function HistoryTab({ membershipId }: { membershipId: string }) {
  const history = useData<JobSnapshot[]>(`person-history-${membershipId}`, () =>
    unwrap(client.GET('/api/v1/people/{membershipId}/history', { params: { path: { membershipId } } })), []);
  if (history.error) return <p role="alert" className="text-sm text-destructive">{history.error}</p>;
  if (!history.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (history.data.length === 0) return <EmptyState icon="history" title="No history yet" description="Job changes show up here." />;
  return (
    <ol className="relative ml-3 border-l border-border" aria-label="Job history">
      {history.data.map((h) => (
        <li key={h.id} className="mb-6 ml-6">
          <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full bg-primary ring-4 ring-background" aria-hidden />
          <p className="text-sm font-semibold text-foreground">{longDate(h.effectiveOn)}</p>
          <ul className="mt-1 space-y-0.5 text-sm text-body">
            {h.changed.map((f) => (
              <li key={f}>
                {f === 'started'
                  ? <>Joined{h.jobTitle ? ` as ${h.jobTitle}` : ''}{h.departmentName ? ` in ${h.departmentName}` : ''}</>
                  : <><span className="text-muted-foreground">{CHANGE_LABELS[f] ?? f}:</span> {describe(h, f)}</>}
              </li>
            ))}
          </ul>
          {h.note && <p className="mt-1 text-xs text-muted-foreground">“{h.note}”</p>}
          {h.recordedByName && <p className="mt-1 text-xs text-faint-foreground">Recorded by {h.recordedByName} on {shortDate(h.recordedAt)}</p>}
        </li>
      ))}
    </ol>
  );
}
