'use client';

import { useMemo, useState } from 'react';
import { Button, cn, DataList, Dropdown, Field, FormStack, Icon, Input, List, ListRow, Page, Section, Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, StatGroup, Textarea } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { plural, rows, StatusBadge, useAct } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { dateRange } from '@/lib/dates';
import { balances, cancelLeave, decideLeave, leaveRequests, leaveTypes, requestLeave, saveLeaveType, teamBalances, whosOut, type Leave, type LeaveType, type TeamLeaveEntry } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { NEW, PeopleTabs, today } from './people-parts';

const LEAVE_STATUS: Record<string, string> = { pending: 'Waiting', rejected: 'Declined' };

const monthOf = (iso: string) => iso.slice(0, 7);
function shiftMonth(ym: string, by: number) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function daysIn(ym: string) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
}
const weekday = (iso: string) => new Date(`${iso}T12:00:00`).getDay();
/** Weekdays from one date to another, both included: what a leave request will count. */
export function workingDays(from: string, to: string) {
  if (!from || !to || to < from) return 0;
  let n = 0;
  for (let d = new Date(`${from}T12:00:00`); d <= new Date(`${to}T12:00:00`); d.setDate(d.getDate() + 1)) if (d.getDay() % 6 !== 0) n++;
  return n;
}

/**
 * Who is out in a month, one row a person and one column a day: approved leave as a solid bar, leave still
 * waiting for a decision as a lighter one, weekends shaded and today marked.
 */
export function WhosOut({ month, entries }: { month: string; entries: readonly TeamLeaveEntry[] }) {
  const days = daysIn(month);
  const now = today();
  const people = useMemo(() => {
    const by = new Map<string, { id: string; name: string; list: TeamLeaveEntry[] }>();
    for (const e of entries) {
      const p = by.get(e.personId) ?? { id: e.personId, name: e.personName, list: [] };
      p.list.push(e);
      by.set(e.personId, p);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [entries]);
  if (people.length === 0) return <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Nobody is out this month.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full border-collapse text-xs" aria-label={`Who's out, ${new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`}>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-40 bg-card px-3 py-2 text-left font-medium text-muted-foreground">Person</th>
            {days.map((d) => (
              <th key={d} scope="col" className={cn('min-w-6 px-0 py-2 text-center font-normal tabular-nums', weekday(d) % 6 === 0 ? 'bg-secondary/60 text-faint-foreground' : 'text-muted-foreground', d === now && 'font-semibold text-primary')}>
                <span aria-hidden>{Number(d.slice(8))}</span>
                <span className="sr-only">{d}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.id} className="border-t border-border">
              <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1.5 text-left font-normal">
                <span className="flex items-center gap-2 text-sm text-foreground"><PersonAvatar membershipId={p.id} name={p.name} size="sm" />{p.name}</span>
                <span className="sr-only">{p.list.map((e) => `${e.type ? `${e.type}, ` : ''}${dateRange(e.from, e.to)}${e.status === 'pending' ? ', waiting for a decision' : ''}`).join('; ')}</span>
              </th>
              {days.map((d) => {
                const e = p.list.find((x) => x.from <= d && d <= x.to);
                const off = weekday(d) % 6 === 0;
                return (
                  <td key={d} aria-hidden className={cn('h-8 px-0 py-1', off && 'bg-secondary/60', d === now && 'bg-primary-subtle/40')} title={e ? `${e.type ?? 'Out'}: ${dateRange(e.from, e.to)}${e.status === 'pending' ? ' (waiting)' : ''}` : undefined}>
                    {e && !off && <div className={cn('mx-px h-5 rounded-sm', e.status === 'pending' ? 'border border-dashed border-primary bg-primary-subtle' : 'bg-primary')} />}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="flex flex-wrap gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm bg-primary" /> Approved</span>
        <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-dashed border-primary bg-primary-subtle" /> Waiting for a decision</span>
      </p>
    </div>
  );
}

/** Asking for leave, in a side panel: the kind, the days (with how many count), what is left, and why. */
function AskForLeave({ kinds, left, onClose, onSent }: { kinds: LeaveType[]; left: (typeId: string) => number | undefined; onClose: () => void; onSent: () => Promise<void> }) {
  const [v, setV] = useState({ typeId: kinds[0]?.id ?? '', from: '', to: '', reason: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const days = workingDays(v.from, v.to);
  const remaining = left(v.typeId);
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestLeave({ typeId: v.typeId, from: v.from, to: v.to, reason: v.reason.trim() || null });
      await onSent();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <form onSubmit={send} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Ask for leave</SheetTitle>
            <SheetDescription>Weekends don&apos;t count. Your manager decides, and you&apos;re told either way.</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <FormStack>
              <Field id="lv-type" label="Kind"><Dropdown id="lv-type" value={v.typeId} onChange={(t) => set({ typeId: t })} options={kinds.map((t) => ({ value: t.id, label: t.name }))} /></Field>
              <div className="grid grid-cols-2 gap-4">
                <Field id="lv-from" label="First day"><Input id="lv-from" type="date" value={v.from} onChange={(e) => set({ from: e.target.value, to: v.to && v.to < e.target.value ? e.target.value : v.to || e.target.value })} /></Field>
                <Field id="lv-to" label="Last day"><Input id="lv-to" type="date" min={v.from || undefined} value={v.to} onChange={(e) => set({ to: e.target.value })} /></Field>
              </div>
              <div role="status" className="rounded-md bg-secondary px-3 py-2 text-sm">
                {days > 0 ? <span className="font-medium text-foreground">{plural(days, 'working day')}</span> : <span className="text-muted-foreground">Choose the days.</span>}
                {remaining !== undefined && (
                  <span className={cn('block text-xs', days > remaining ? 'text-destructive' : 'text-muted-foreground')}>
                    {days > remaining ? `More than the ${plural(remaining, 'day')} you have left.` : `${plural(remaining - days, 'day')} left after this.`}
                  </span>
                )}
              </div>
              <Field id="lv-reason" label={<>Reason <span className="font-normal text-muted-foreground">(optional)</span></>} hint="Your manager and HR can read it. Others see only that you're out."><Textarea id="lv-reason" rows={3} maxLength={500} value={v.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
              <FormError message={error} />
            </FormStack>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !v.typeId || days === 0}>Ask for leave</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Operations → People → Leave. Your days left, the team's month at a glance, requests waiting on you with
 * their buttons in the row, and (for those with reports) everyone's balances side by side.
 */
export function LeavePage({ ask: startAsking = false }: { ask?: boolean } = {}) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const [month, setMonth] = useState(() => monthOf(today()));
  const days = daysIn(month);
  const types = useData('leave-types', () => leaveTypes(), []);
  const bal = useData('balances', () => balances(), []);
  const leave = useData('leave', () => leaveRequests(), []);
  const out = useData(`whos-out-${month}`, () => whosOut(days[0]!, days[days.length - 1]!), []);
  const team = useData('team-balances', () => teamBalances(), []);
  const act = useAct(leave.reload, bal.reload, out.reload, team.reload);
  const [asking, setAsking] = useState(startAsking);
  const [open, setOpen] = useState<{ what: 'decline' | 'type'; leave?: Leave; type?: LeaveType } | null>(null);
  const close = () => setOpen(null);
  const kinds = rows(types.data);
  const all = rows(leave.data);
  const waiting = all.filter((x) => x.canDecide);
  const mine = all.filter((x) => x.personId === me.user.membershipId).sort((a, b) => b.from.localeCompare(a.from));
  const others = all.filter((x) => !x.canDecide && x.personId !== me.user.membershipId).sort((a, b) => b.from.localeCompare(a.from));
  const left = (id: string) => rows(bal.data).find((b) => b.typeId === id)?.remaining;
  const teamRows = rows(team.data).filter((t) => t.personId !== me.user.membershipId);
  const reloadAll = async () => { await Promise.all([leave.reload(), bal.reload(), out.reload(), team.reload()]); };

  const row = (x: Leave) => (
    <ListRow
      key={x.id}
      leading={<PersonAvatar membershipId={x.personId} name={x.personName} />}
      title={x.personName}
      detail={<>{x.type}, {dateRange(x.from, x.to)} ({plural(x.days, 'day')}){x.reason && ` · ${x.reason}`}{x.decisionNote && ` · ${x.approverName ?? 'Note'}: ${x.decisionNote}`}</>}
      meta={<StatusBadge status={x.status} label={LEAVE_STATUS[x.status]} />}
      actions={
        <>
          {x.canDecide && <Button size="sm" aria-label={`Approve leave for ${x.personName}`} onClick={() => void act(() => decideLeave(x.id, true), `Approved leave for ${x.personName}.`)}>Approve</Button>}
          {x.canDecide && <Button size="sm" variant="secondary" aria-label={`Decline leave for ${x.personName}`} onClick={() => setOpen({ what: 'decline', leave: x })}>Decline</Button>}
          {x.personId === me.user.membershipId && (x.status === 'pending' || (x.status === 'approved' && x.from > today())) && (
            <Button size="sm" variant="ghost" aria-label={`Cancel leave ${dateRange(x.from, x.to)}`} onClick={() => { if (window.confirm('Cancel this leave?')) void act(() => cancelLeave(x.id), 'Leave cancelled.'); }}>Cancel</Button>
          )}
        </>
      }
    />
  );

  return (
    <Page
      title="People operations"
      description="Joining and leaving, time off, reviews and one-to-ones."
      toolbar={<PeopleTabs current="leave" />}
      actions={kinds.length > 0 && <Button size="sm" onClick={() => setAsking(true)}>{NEW} Ask for leave</Button>}
    >
      <div className="space-y-8">
        <Section title={`Your days in ${new Date().getFullYear()}`}>
          {bal.data && rows(bal.data).length === 0 && <p className="text-sm text-muted-foreground">{manager ? 'Add the kinds of leave people can take, below.' : 'No kinds of leave are set up yet. Ask an admin.'}</p>}
          <StatGroup stats={rows(bal.data).map((b) => ({ label: b.type, value: `${b.remaining} left`, sub: `${b.used} of ${plural(b.allowed, 'day')} used` }))} />
        </Section>

        {waiting.length > 0 && (
          <Section title="Waiting for your decision">
            <List>{waiting.map(row)}</List>
          </Section>
        )}

        <Section
          title="Who's out"
          actions={
            <div className="flex items-center gap-1">
              <Button size="icon-sm" variant="ghost" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="chevron_left" size={18} /></Button>
              <span className="min-w-32 text-center text-sm font-medium text-foreground">{new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
              <Button size="icon-sm" variant="ghost" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron_right" size={18} /></Button>
              {month !== monthOf(today()) && <Button size="sm" variant="ghost" onClick={() => setMonth(monthOf(today()))}>This month</Button>}
            </div>
          }
        >
          {out.error ? <p role="alert" className="text-sm text-destructive">{out.error}</p> : <WhosOut month={month} entries={rows(out.data)} />}
        </Section>

        <Section title="Your leave">
          {leave.error && <p role="alert" className="text-sm text-destructive">{leave.error}</p>}
          {leave.data && mine.length === 0 ? <p className="text-sm text-muted-foreground">You haven&apos;t asked for any leave.</p> : <List>{mine.map(row)}</List>}
        </Section>

        {teamRows.length > 0 && (
          <Section title="Team balances" description={`Days left in ${new Date().getFullYear()}, by kind of leave.`}>
            <DataList
              label="Team balances"
              rows={teamRows}
              rowKey={(t) => t.personId}
              search={(t) => t.personName}
              columns={[
                { key: 'person', header: 'Person', sort: (t) => t.personName, cell: (t) => <span className="flex items-center gap-2 font-medium text-foreground"><PersonAvatar membershipId={t.personId} name={t.personName} size="sm" />{t.personName}</span> },
                ...kinds.map((k) => ({
                  key: k.id,
                  header: k.name,
                  align: 'right' as const,
                  sort: (t: (typeof teamRows)[number]) => t.balances.find((b) => b.typeId === k.id)?.remaining ?? null,
                  cell: (t: (typeof teamRows)[number]) => {
                    const b = t.balances.find((x) => x.typeId === k.id);
                    return b ? <span className={cn('tabular-nums', b.remaining <= 0 && 'font-medium text-destructive')}>{b.remaining} <span className="text-muted-foreground">of {b.allowed}</span></span> : '–';
                  },
                })),
              ]}
            />
          </Section>
        )}

        {others.length > 0 && (
          <Section title="Team requests">
            <List>{others.map(row)}</List>
          </Section>
        )}

        {manager && (
          <Section title="Kinds of leave" actions={<Button size="sm" variant="outline" onClick={() => setOpen({ what: 'type' })}>{NEW} New kind</Button>}>
            {kinds.length > 0 && (
              <List>
                {kinds.map((t) => <ListRow key={t.id} title={t.name} meta={`${plural(t.daysPerYear, 'day')} a year`} actions={<Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setOpen({ what: 'type', type: t })}>Edit</Button>} />)}
              </List>
            )}
          </Section>
        )}
      </div>

      {asking && kinds.length > 0 && <AskForLeave kinds={kinds} left={left} onClose={() => setAsking(false)} onSent={reloadAll} />}
      {open?.what === 'decline' && open.leave && (
        <RecordForm
          title={`Decline leave for ${open.leave.personName}`}
          description={`${open.leave.type}, ${dateRange(open.leave.from, open.leave.to)} (${plural(open.leave.days, 'day')}).`}
          submitLabel="Decline"
          fields={[{ key: 'note', label: 'Why not?', type: 'textarea', required: true, maxLength: 1000 }]}
          onSubmit={async (v) => { await decideLeave(open.leave!.id, false, v.note); await reloadAll(); }}
          onClose={close}
        />
      )}
      {open?.what === 'type' && (
        <RecordForm
          title={open.type ? 'Edit kind of leave' : 'New kind of leave'}
          submitLabel={open.type ? 'Save' : 'Add'}
          initial={open.type && { name: open.type.name, daysPerYear: String(open.type.daysPerYear) }}
          fields={[{ key: 'name', label: 'Name', required: true, maxLength: 60 }, { key: 'daysPerYear', label: 'Days a year', type: 'number', required: true, min: 0, max: 366 }]}
          onSubmit={async (v) => { await saveLeaveType(open.type?.id ?? null, { name: v.name, daysPerYear: Number(v.daysPerYear) }); await Promise.all([types.reload(), bal.reload(), team.reload()]); }}
          onClose={close}
        />
      )}
    </Page>
  );
}

