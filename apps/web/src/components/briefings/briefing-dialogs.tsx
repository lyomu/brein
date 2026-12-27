'use client';

import { useState, type FormEvent } from 'react';
import {
  Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Dropdown, Field, Input, toast,
} from '@company-brain/design-system';

import { usePeople, useTeams } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { listChannels } from '@/lib/chat';
import {
  createBriefing, createSchedule, shareBriefing, updateSchedule,
  type Briefing, type BriefingSchedule, type BriefingScope, type ScheduleInput,
} from '@/lib/insights-ai';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';
import { TimeZonePicker } from '@/components/time-zone-picker';

/** The company, a team or a project to write about; the company only for people who manage the workspace. */
function ScopePicker({ id, manager, kind, scopeId, onChange }: { id: string; manager: boolean; kind: BriefingScope; scopeId: string; onChange: (k: BriefingScope, id: string) => void }) {
  const teams = useTeams();
  const projects = useData('projects', () => listProjects(), []);
  const projectOptions = (Array.isArray(projects.data) ? projects.data : []).map((p) => ({ value: p.id, label: p.name }));
  const kinds = [...(manager ? [{ value: 'company', label: 'The whole company' }] : []), { value: 'team', label: 'A team' }, { value: 'project', label: 'A project' }];
  return (
    <>
      <Field id={`${id}-kind`} label="About">
        <Dropdown id={`${id}-kind`} value={kind} options={kinds} onChange={(v) => onChange(v as BriefingScope, '')} />
      </Field>
      {kind === 'team' && (
        <Field id={`${id}-team`} label="Team" hint="Team briefings are for the team's members.">
          <Dropdown id={`${id}-team`} value={scopeId} options={[{ value: '', label: 'Choose a team' }, ...teams]} onChange={(v) => onChange('team', v)} />
        </Field>
      )}
      {kind === 'project' && (
        <Field id={`${id}-project`} label="Project">
          <Dropdown id={`${id}-project`} value={scopeId} options={[{ value: '', label: 'Choose a project' }, ...projectOptions]} onChange={(v) => onChange('project', v)} />
        </Field>
      )}
    </>
  );
}

const PERIODS = [{ value: 'weekly', label: 'Weekly (the last 7 days)' }, { value: 'daily', label: 'Daily (today)' }];

export function WriteBriefing({ manager, onClose, onWritten }: { manager: boolean; onClose: () => void; onWritten: (b: Briefing) => void }) {
  const [period, setPeriod] = useState<'daily' | 'weekly'>('weekly');
  const [kind, setKind] = useState<BriefingScope>(manager ? 'company' : 'team');
  const [scopeId, setScopeId] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onWritten(await createBriefing(period, kind, scopeId));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Write a briefing</DialogTitle>
            <DialogDescription>The figures are gathered first, as you, and compared with the period before. The AI only words them and cites each one.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Field id="wb-period" label="Period">
              <Dropdown id="wb-period" value={period} options={PERIODS} onChange={(v) => setPeriod(v as 'daily' | 'weekly')} />
            </Field>
            <ScopePicker id="wb" manager={manager} kind={kind} scopeId={scopeId} onChange={(k, i) => { setKind(k); setScopeId(i); }} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || (kind !== 'company' && !scopeId)}>{busy ? 'Writing…' : 'Write it'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Tick boxes for people, with a filter once the list is long. */
function PeoplePicker({ chosen, onChange, exclude }: { chosen: string[]; onChange: (ids: string[]) => void; exclude?: string }) {
  const people = usePeople();
  const [q, setQ] = useState('');
  const all = people.options.filter((p) => p.value !== exclude && p.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-2">
      {people.options.length > 8 && <Input aria-label="Find people" placeholder="Find people" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2" aria-label="People">
        {all.map((p) => (
          <li key={p.value}>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={chosen.includes(p.value)} onCheckedChange={(v) => onChange(v ? [...chosen, p.value] : chosen.filter((x) => x !== p.value))} />
              {p.label}
            </label>
          </li>
        ))}
        {all.length === 0 && <li className="text-sm text-muted-foreground">No one to show.</li>}
      </ul>
    </div>
  );
}

function useChannelOptions() {
  const ch = useData('chat-channels', () => listChannels(), []);
  return (Array.isArray(ch.data) ? ch.data : []).filter((c) => c.kind === 'channel').map((c) => ({ value: c.id, label: `#${c.name}` }));
}

export function ShareBriefing({ briefing, me, onClose, onShared }: { briefing: Briefing; me: string; onClose: () => void; onShared: (b: Briefing) => void }) {
  const [people, setPeople] = useState<string[]>([]);
  const [channel, setChannel] = useState('');
  const [busy, setBusy] = useState(false);
  const channels = useChannelOptions();
  const already = new Set(briefing.sharedWith.map((r) => r.id));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onShared(await shareBriefing(briefing.id, people.filter((p) => !already.has(p)), channel));
      toast(channel ? 'Shared, and posted to the channel.' : 'Shared.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Share this briefing</DialogTitle>
            <DialogDescription>
              The people you choose will see every figure in it, including ones they could not open themselves. Each is told it is waiting for them.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Field id="sb-people" label="People">
              <PeoplePicker chosen={people} onChange={setPeople} exclude={me} />
            </Field>
            <Field id="sb-channel" label="Also post to a channel" hint="The text is posted as a message from you; you must be in the channel.">
              <Dropdown id="sb-channel" value={channel} options={[{ value: '', label: 'No channel' }, ...channels]} onChange={setChannel} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || (!people.some((p) => !already.has(p)) && !channel)}>Share</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) => ({ value: String(i + 1), label: d }));
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));

export function ScheduleForm({ schedule, manager, me, onClose, onSaved }: { schedule?: BriefingSchedule; manager: boolean; me: string; onClose: () => void; onSaved: (s: BriefingSchedule[]) => void }) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [v, setV] = useState<ScheduleInput>(() => ({
    period: (schedule?.period ?? 'weekly') as 'daily' | 'weekly',
    scopeKind: (schedule?.scopeKind ?? (manager ? 'company' : 'team')) as BriefingScope,
    scopeId: schedule?.scopeId ?? '',
    weekday: schedule?.weekday ?? 1,
    atHour: schedule?.atHour ?? 8,
    timezone: schedule?.timezone ?? zone,
    recipients: schedule?.recipients.map((r) => r.id) ?? [],
    channelId: schedule?.channelId ?? '',
    paused: schedule?.paused ?? false,
  }));
  const [busy, setBusy] = useState(false);
  const channels = useChannelOptions();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: ScheduleInput = { ...v, weekday: v.period === 'weekly' ? v.weekday : null, scopeId: v.scopeKind === 'company' ? null : v.scopeId, channelId: v.channelId || null };
    try {
      onSaved(schedule ? await updateSchedule(schedule.id, body) : await createSchedule(body));
      toast(schedule ? 'Schedule saved.' : 'Scheduled. The first one arrives at the next chosen time.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md" className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{schedule ? 'Edit the schedule' : 'Schedule a briefing'}</DialogTitle>
            <DialogDescription>It is written as you, with what you can see, and arrives as a notification (and by email if you get those).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <Field id="bs-period" label="How often" className="col-span-2 sm:col-span-1">
              <Dropdown id="bs-period" value={v.period} options={[{ value: 'weekly', label: 'Every week' }, { value: 'daily', label: 'Every day' }]} onChange={(p) => setV({ ...v, period: p as 'daily' | 'weekly' })} />
            </Field>
            {v.period === 'weekly' && (
              <Field id="bs-day" label="On" className="col-span-2 sm:col-span-1">
                <Dropdown id="bs-day" value={String(v.weekday ?? 1)} options={WEEKDAYS} onChange={(d) => setV({ ...v, weekday: Number(d) })} />
              </Field>
            )}
            <Field id="bs-hour" label="At" className="col-span-2 sm:col-span-1">
              <Dropdown id="bs-hour" value={String(v.atHour)} options={HOURS} onChange={(h) => setV({ ...v, atHour: Number(h) })} />
            </Field>
            <Field id="bs-zone" label="Time zone" className="col-span-2 sm:col-span-1">
              <TimeZonePicker id="bs-zone" value={v.timezone} onChange={(z) => setV({ ...v, timezone: z })} />
            </Field>
            <div className="col-span-2 space-y-4">
              <ScopePicker id="bs" manager={manager} kind={v.scopeKind} scopeId={v.scopeId ?? ''} onChange={(k, i) => setV({ ...v, scopeKind: k, scopeId: i })} />
              <Field id="bs-people" label="Also send it to">
                <PeoplePicker chosen={v.recipients} onChange={(r) => setV({ ...v, recipients: r })} exclude={me} />
              </Field>
              <Field id="bs-channel" label="And post it to">
                <Dropdown id="bs-channel" value={v.channelId ?? ''} options={[{ value: '', label: 'No channel' }, ...channels]} onChange={(c) => setV({ ...v, channelId: c })} />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || (v.scopeKind !== 'company' && !v.scopeId)}>{schedule ? 'Save' : 'Schedule'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
