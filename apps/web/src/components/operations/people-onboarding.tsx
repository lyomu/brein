'use client';

import { useState } from 'react';
import { Badge, Button, Checkbox, cn, EmptyState, Heading, Icon, Page, Section } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { ActionMenu, rows, useAct, usePeople } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { addItem, deleteItem, processes, startProcess, tickItem, type LifecycleProcess } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { EquipmentSection } from './equipment-section';
import { NEW, PeopleTabs, today } from './people-parts';

/** Operations → People → Onboarding and offboarding: a checklist for each person joining or leaving. */
export function OnboardingPage() {
  return (
    <Page title="People operations" description="Joining and leaving, time off, reviews and one-to-ones." toolbar={<PeopleTabs current="onboarding" />}>
      <Checklists />
    </Page>
  );
}

// ---- Onboarding and offboarding

function Checklists() {
  const manager = can(useMe(), 'org.manage');
  const p = useData('lifecycle', () => processes(), []);
  const people = usePeople();
  const [starting, setStarting] = useState(false);
  // What is left to do comes first; the newest first within that.
  const all = [...rows(p.data)].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.startDate.localeCompare(a.startDate));
  return (
    <Section title="Checklists" actions={manager && all.length > 0 && <Button size="sm" onClick={() => setStarting(true)}>{NEW} Start a checklist</Button>}>
      {p.error && <p role="alert" className="text-sm text-destructive">{p.error}</p>}
      {p.data && all.length === 0 && <EmptyState icon="badge" title="Nobody is joining or leaving" description={manager ? 'Start a checklist and each step goes to the right person.' : 'Steps for you show up here.'} cta={manager ? { label: 'Start a checklist', onClick: () => setStarting(true) } : undefined} />}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
        {all.map((x) => <Checklist key={x.id} process={x} reload={p.reload} manager={manager} />)}
      </div>
      {starting && (
        <RecordForm
          title="Start a checklist"
          description="The usual steps are added and handed out; you can add your own after."
          submitLabel="Start"
          initial={{ kind: 'onboarding', startDate: today() }}
          fields={[
            { key: 'kind', label: 'What is happening', type: 'select', required: true, options: [{ value: 'onboarding', label: 'Someone is joining' }, { value: 'offboarding', label: 'Someone is leaving' }] },
            { key: 'personId', label: 'Person', type: 'select', required: true, options: people.options },
            { key: 'startDate', label: 'Date', type: 'date', required: true },
          ]}
          onSubmit={async (v) => { await startProcess(v); await p.reload(); }}
          onClose={() => setStarting(false)}
        />
      )}
    </Section>
  );
}

function Checklist({ process: p, reload, manager }: { process: LifecycleProcess; reload: () => Promise<void>; manager: boolean }) {
  const me = useMe();
  const people = usePeople();
  const act = useAct(reload);
  const [open, setOpen] = useState(p.status !== 'done');
  const [adding, setAdding] = useState(false);
  const done = p.items.filter((i) => i.done).length;
  const verb = p.kind === 'onboarding' ? 'Joining' : 'Leaving';
  return (
    <section aria-label={`${verb}: ${p.personName}`} className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <PersonAvatar membershipId={p.personId} name={p.personName} />
        <div className="min-w-0 flex-1">
          <Heading size="card">{p.personName}</Heading>
          <p className="text-xs text-muted-foreground">{verb} {shortDate(p.startDate)} · {done} of {p.items.length} done</p>
        </div>
        {p.status === 'done' && <Badge variant="success" dot>Finished</Badge>}
        <Button size="icon-sm" variant="ghost" aria-expanded={open} aria-label={`Steps for ${p.personName}`} onClick={() => setOpen(!open)}><Icon name={open ? 'expand_less' : 'expand_more'} size={18} /></Button>
      </div>
      <div aria-hidden="true" className="h-1 bg-secondary"><div className="h-full bg-primary" style={{ width: `${p.items.length ? (done / p.items.length) * 100 : 0}%` }} /></div>
      {open && (
        <>
          <ul className="divide-y divide-border">
            {p.items.map((i) => {
              const allowed = manager || i.assigneeId === me.user.membershipId;
              const late = !i.done && !!i.dueDate && i.dueDate < today();
              return (
                <li key={i.id} className="flex items-center gap-1 pr-2">
                  <label className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-sm', allowed && 'cursor-pointer hover:bg-secondary')}>
                    <Checkbox aria-label={`${i.title} for ${p.personName}`} checked={i.done} disabled={!allowed} onCheckedChange={(c) => void act(() => tickItem(i.id, c === true))} />
                    <span className={cn('min-w-0 flex-1', i.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{i.title}</span>
                    <span className="shrink-0 text-right text-xs text-muted-foreground">
                      <span className="block">{i.assigneeName ?? 'Nobody'}</span>
                      {i.dueDate && !i.done && <span className={cn('block', late && 'font-medium text-destructive')}>{late ? 'Overdue' : 'Due'} {shortDate(i.dueDate)}</span>}
                    </span>
                  </label>
                  <ActionMenu label={`Actions for ${i.title}`} actions={[{ label: 'Remove', icon: 'delete', hidden: !manager, onSelect: () => { if (window.confirm(`Remove “${i.title}”?`)) void act(() => deleteItem(i.id)); } }]} />
                </li>
              );
            })}
          </ul>
          {manager && p.kind === 'offboarding' && p.status !== 'done' && (
            <div className="border-t border-border px-4 py-3"><EquipmentSection personId={p.personId} size="card" returnable onReturned={() => void reload()} /></div>
          )}
          {manager && <div className="border-t border-border px-2 py-2"><Button size="sm" variant="ghost" onClick={() => setAdding(true)}>{NEW} Add step</Button></div>}
        </>
      )}
      {adding && (
        <RecordForm
          title={`Add a step for ${p.personName}`}
          submitLabel="Add step"
          fields={[
            { key: 'title', label: 'What needs doing', required: true, maxLength: 200 },
            { key: 'assigneeId', label: 'Who does it', type: 'select', half: true, options: [{ value: '', label: 'Nobody yet' }, ...people.options] },
            { key: 'dueDate', label: 'Due', type: 'date', half: true },
          ]}
          onSubmit={async (v) => { await addItem(p.id, { title: v.title, assigneeId: v.assigneeId || null, dueDate: v.dueDate || null }); await reload(); }}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
}
