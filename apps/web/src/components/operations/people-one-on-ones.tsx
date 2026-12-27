'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, Checkbox, cn, EmptyState, Field, Icon, Input, List, ListRow, Page, Section, Textarea } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { plural, RecordLayout, rows, useAct, usePeople } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { addPoint, deletePoint, getOneOnOne, oneOnOnes, savePrivateNote, scheduleOneOnOne, updateOneOnOne, updatePoint, type OneOnOne } from '@/lib/operations';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { addDays, NEW, PeopleTabs, today } from './people-parts';

const otherOf = (x: OneOnOne, me: string) => (x.managerId === me ? { id: x.reportId, name: x.reportName, report: true } : { id: x.managerId, name: x.managerName, report: false });

/** Operations → People → One-to-ones: one card a person, with the next meeting, open talking points and the history. */
export function OneOnOnesPage() {
  const me = useMe().user.membershipId;
  const router = useRouter();
  const { reports, reportsPickable } = usePeople();
  const o = useData('one-on-ones', () => oneOnOnes(), []);
  const [planning, setPlanning] = useState<string | null>(null);
  const all = rows(o.data);
  const now = today();
  const people = [...new Map(all.map((x) => { const p = otherOf(x, me); return [p.id, p] as const; })).values()].sort((a, b) => Number(b.report) - Number(a.report) || a.name.localeCompare(b.name));
  // Reports with no one-to-one yet still get a card, so the first one is a click away.
  const fresh = reports.filter((r) => !people.some((p) => p.id === r.value)).map((r) => ({ id: String(r.value), name: r.label, report: true }));

  return (
    <Page
      title="People operations"
      description="Joining and leaving, time off, reviews and one-to-ones."
      toolbar={<PeopleTabs current="one-on-ones" />}
      actions={reports.length > 0 && <Button size="sm" onClick={() => setPlanning('')}>{NEW} Plan a one-to-one</Button>}
    >
      {o.error && <p role="alert" className="text-sm text-destructive">{o.error}</p>}
      {o.data && all.length === 0 && fresh.length === 0 && <EmptyState icon="forum" title="No one-to-ones yet" description="Your manager plans these. Only the two of you can read them." />}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        {[...people, ...fresh].map((p) => {
          const list = all.filter((x) => otherOf(x, me).id === p.id).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
          const next = [...list].reverse().find((x) => x.scheduledFor >= now);
          const earlier = list.filter((x) => x.scheduledFor < now).slice(0, 3);
          const openPoints = (next ?? list[0])?.points.filter((t) => !t.done).length ?? 0;
          return (
            <li key={p.id} className="rounded-lg border border-border bg-card">
              <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <PersonAvatar membershipId={p.id} name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-foreground">{p.name}</p>
                  <p className="text-xs text-muted-foreground">{p.report ? 'Reports to you' : 'Your manager'}</p>
                </div>
                {p.report && <Button size="sm" variant="ghost" aria-label={`Plan a one-to-one with ${p.name}`} onClick={() => setPlanning(p.id)}>{NEW} Plan</Button>}
              </div>
              <div className="space-y-3 px-4 py-3 text-sm">
                {next ? (
                  <Link href={`/operations/people/one-on-ones/${next.id}`} className="flex items-center gap-3 rounded-md bg-primary-subtle px-3 py-2 hover:underline">
                    <Icon name="event" size={18} className="text-primary" />
                    <span className="flex-1 font-medium text-foreground">Next: {shortDate(next.scheduledFor)}</span>
                    {openPoints > 0 && <Badge variant="info">{plural(openPoints, 'talking point')}</Badge>}
                  </Link>
                ) : <p className="text-muted-foreground">Nothing planned.</p>}
                {earlier.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Earlier</p>
                    <ul className="space-y-1">
                      {earlier.map((x) => <li key={x.id}><Link href={`/operations/people/one-on-ones/${x.id}`} className="text-body hover:underline">{shortDate(x.scheduledFor)}</Link>{x.notes && <span className="text-muted-foreground"> · notes</span>}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {planning !== null && (
        <RecordForm
          title="Plan a one-to-one"
          description="Talking points not ticked off last time carry over. Only the two of you can read it."
          submitLabel="Plan"
          initial={{ reportId: planning, scheduledFor: addDays(now, 7) }}
          fields={[{ key: 'reportId', label: 'With', type: 'person', required: true, people: reportsPickable }, { key: 'scheduledFor', label: 'Date', type: 'date', required: true }]}
          onSubmit={async (v) => { const made = await scheduleOneOnOne(v); router.push(`/operations/people/one-on-ones/${made.id}`); }}
          onClose={() => setPlanning(null)}
        />
      )}
    </Page>
  );
}

/** A text kept by its own Save button, which says when it was saved. */
function NoteBox({ id, label, hint, initial, rows: lines = 6, onSave, tone }: { id: string; label: string; hint: string; initial: string; rows?: number; onSave: (text: string) => Promise<unknown>; tone?: 'private' }) {
  const [text, setText] = useState(initial);
  const [kept, setKept] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await onSave(text);
      setKept(text);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn('space-y-2', tone === 'private' && 'rounded-lg bg-secondary p-3')}>
      <Field id={id} label={<span className="flex items-center gap-1.5">{tone === 'private' && <Icon name="lock" size={14} />}{label}</span>} hint={hint} error={error}>
        <Textarea id={id} rows={lines} maxLength={10000} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={busy || text === kept} onClick={() => void save()}>Save</Button>
        <span role="status" className="text-xs text-muted-foreground">{text === kept ? (kept === initial ? '' : 'Saved') : 'Not saved yet'}</span>
      </div>
    </div>
  );
}

/**
 * One one-to-one: talking points either person adds and ticks off, notes both can read, and a private note
 * only its writer sees. The manager can plan the next one from here; open points go with it.
 */
export function OneOnOnePage({ id }: { id: string }) {
  const me = useMe().user.membershipId;
  const router = useRouter();
  const o = useData(`one-on-one-${id}`, () => getOneOnOne(id), null as OneOnOne | null);
  const all = useData('one-on-ones', () => oneOnOnes(), []);
  const act = useAct(o.reload);
  const [point, setPoint] = useState('');
  const [planning, setPlanning] = useState(false);
  const crumb = <Link href="/operations/people/one-on-ones" className="hover:underline">One-to-ones</Link>;
  const d = o.data;
  if (!d) return <Page title={o.error ? 'One-to-one' : 'Loading…'} breadcrumb={crumb}>{o.error && <p role="alert" className="text-sm text-destructive">{o.error}</p>}</Page>;
  const other = otherOf(d, me);
  const manager = d.managerId === me;
  const history = rows(all.data).filter((x) => x.id !== d.id && otherOf(x, me).id === other.id).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor)).slice(0, 6);
  const open = d.points.filter((t) => !t.done);
  const done = d.points.filter((t) => t.done);

  const pointRow = (t: OneOnOne['points'][number]) => (
    <li key={t.id} className="flex items-start gap-3 px-3 py-2">
      <Checkbox className="mt-0.5" aria-label={t.body} checked={t.done} onCheckedChange={(c) => void act(() => updatePoint(id, t.id, { done: c === true }))} />
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm', t.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{t.body}</p>
        <p className="text-xs text-muted-foreground">{t.authorId === me ? 'You' : t.authorName}</p>
      </div>
      {t.authorId === me && <Button size="icon-sm" variant="ghost" aria-label={`Remove “${t.body}”`} onClick={() => void act(() => deletePoint(id, t.id))}><Icon name="close" size={16} /></Button>}
    </li>
  );

  return (
    <Page
      title={`One-to-one with ${other.name}`}
      breadcrumb={crumb}
      description={`${shortDate(d.scheduledFor)} · only the two of you can read this`}
      actions={manager && <Button size="sm" variant="secondary" onClick={() => setPlanning(true)}>{NEW} Plan the next one</Button>}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Your private note" size="card">
              <NoteBox key={`${d.id}-private`} id="oo-private" tone="private" label="Only you" hint={`${other.name} can't read this.`} initial={d.privateNote} rows={8} onSave={(t) => savePrivateNote(id, t)} />
            </Section>
            {history.length > 0 && (
              <Section title={`Earlier with ${other.name}`} size="card">
                <List>
                  {history.map((x) => <ListRow key={x.id} title={<Link href={`/operations/people/one-on-ones/${x.id}`} className="hover:underline">{shortDate(x.scheduledFor)}</Link>} meta={x.points.length ? plural(x.points.length, 'point') : undefined} />)}
                </List>
              </Section>
            )}
          </>
        }
      >
        <Section title="Talking points" description="Either of you can add one before or during the meeting.">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addPoint(id, point.trim()); setPoint(''); }); }}>
            <Input aria-label="New talking point" placeholder="Something to talk about" maxLength={500} value={point} onChange={(e) => setPoint(e.target.value)} />
            <Button type="submit" size="sm" disabled={!point.trim()}>Add</Button>
          </form>
          {d.points.length === 0 ? <p className="text-sm text-muted-foreground">No talking points yet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {open.map(pointRow)}
              {done.map(pointRow)}
            </ul>
          )}
        </Section>
        <Section title="Shared notes">
          {d.agenda && <div className="rounded-md bg-secondary px-3 py-2 text-sm"><p className="text-xs font-medium text-muted-foreground">Agenda</p><p className="whitespace-pre-wrap text-foreground">{d.agenda}</p></div>}
          <NoteBox key={`${d.id}-notes`} id="oo-notes" label="Notes" hint={`${other.name} can read and change these.`} initial={d.notes} rows={10} onSave={async (t) => { await updateOneOnOne(id, { notes: t }); }} />
        </Section>
      </RecordLayout>
      {planning && (
        <RecordForm
          title={`Plan the next one-to-one with ${other.name}`}
          description={open.length ? `${plural(open.length, 'open talking point')} carry over.` : undefined}
          submitLabel="Plan"
          initial={{ scheduledFor: addDays(d.scheduledFor > today() ? d.scheduledFor : today(), 14) }}
          fields={[{ key: 'scheduledFor', label: 'Date', type: 'date', required: true }]}
          onSubmit={async (v) => { const made = await scheduleOneOnOne({ reportId: d.reportId, scheduledFor: v.scheduledFor }); router.push(`/operations/people/one-on-ones/${made.id}`); }}
          onClose={() => setPlanning(false)}
        />
      )}
    </Page>
  );
}
