'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { balances, decideLeave, leaveRequests, leaveTypes, processes, requestLeave, reviews, tickItem } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/** Operations → People: onboarding and offboarding steps, leave with balances, and reviews. */
const tabs = ['steps', 'leave', 'reviews'] as const;

export function PeopleOpsPage({ tab }: { tab?: string } = {}) {
  const procs = useData('lifecycle', () => processes(), []);
  const types = useData('leave-types', () => leaveTypes(), []);
  const bal = useData('balances', () => balances(), []);
  const leave = useData('leave', () => leaveRequests(), []);
  const revs = useData('reviews', () => reviews(), []);
  const [typeId, setTypeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    try {
      await requestLeave({ typeId: typeId || list(types.data)[0]?.id || "", from, to });
      void leave.reload();
      void bal.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  const run = async (p: Promise<unknown>, reload: () => Promise<void>) => {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">People operations</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <Tabs defaultValue={tabs.find((t) => t === tab) ?? 'steps'}>
          <TabsList>
            <TabsTrigger value="steps">Onboarding and offboarding</TabsTrigger>
            <TabsTrigger value="leave">Leave</TabsTrigger>
            <TabsTrigger value="reviews">Reviews</TabsTrigger>
          </TabsList>
          <TabsContent value="steps">
            {list(procs.data).length === 0 && <EmptyState icon="badge" title="Nothing in progress" description="Managers start onboarding or offboarding for a person." />}
            {list(procs.data).map((p) => (
              <section key={p.id} aria-label={`${p.kind} for ${p.personName}`} className="mb-3">
                <h2 className="text-xs font-semibold text-foreground capitalize">{p.kind}: {p.personName} ({p.status})</h2>
                <ul className="text-xs">
                  {p.items.map((i) => (
                    <li key={i.id} className="flex items-center gap-2">
                      <input type="checkbox" aria-label={`${i.title} for ${p.personName}`} checked={i.done} onChange={(e) => void run(tickItem(i.id, e.target.checked), procs.reload)} />
                      <span className={i.done ? 'text-muted-foreground line-through' : 'text-foreground'}>{i.title}</span>
                      {i.assigneeName && <span className="text-muted-foreground">{i.assigneeName}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </TabsContent>
          <TabsContent value="leave">
            <ul className="mb-2 text-xs text-foreground">{list(bal.data).map((b) => <li key={b.typeId}>{b.type}: {b.remaining} of {b.allowed} days left</li>)}</ul>
            <form onSubmit={ask} className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="leave-type">Type</Label>
                <select id="leave-type" className="rounded border border-border bg-background px-2 py-1 text-xs" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                  {list(types.data).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="leave-from">From</Label><Input id="leave-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="leave-to">To</Label><Input id="leave-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!from || !to}>Ask for leave</Button>
            </form>
            <ul className="mt-3 divide-y divide-border text-xs">
              {list(leave.data).map((l) => (
                <li key={l.id} className="flex items-center gap-2 py-1">
                  <span className="flex-1 text-foreground">{l.personName}: {l.type}, {l.from} to {l.to} ({l.days} days), {l.status}</span>
                  {l.canDecide && <Button size="sm" onClick={() => void run(decideLeave(l.id, true), leave.reload)}>Approve</Button>}
                  {l.canDecide && <Button size="sm" variant="outline" onClick={() => void run(decideLeave(l.id, false), leave.reload)}>Decline</Button>}
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="reviews">
            {list(revs.data).length === 0 && <p className="text-xs text-muted-foreground">No reviews for you right now.</p>}
            <ul className="text-xs text-foreground">
              {list(revs.data).map((r) => <li key={r.id}>{r.cycleName}: {r.revieweeName} by {r.reviewerName}, {r.status}{r.rating ? `, ${r.rating}/5` : ''}</li>)}
            </ul>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
