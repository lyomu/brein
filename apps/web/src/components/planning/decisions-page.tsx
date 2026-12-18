'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Textarea, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { createDecision, listDecisions } from '@/lib/planning';
import { useData } from '@/lib/use-data';

/** Knowledge → Decisions: what was decided, by whom, when, why, and the work that followed. */
export function DecisionsPage() {
  const [q, setQ] = useState('');
  const decisions = useData(`decisions-${q}`, () => listDecisions(q), []);
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const list = Array.isArray(decisions.data) ? decisions.data : [];

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createDecision({ title, rationale: why });
      setTitle('');
      setWhy('');
      void decisions.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Decisions</h1>
        <div className="ml-auto w-56">
          <Label htmlFor="decision-search" className="sr-only">Search decisions</Label>
          <Input id="decision-search" placeholder="Search decisions" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {decisions.error && <p role="alert" className="text-sm text-destructive">{decisions.error}</p>}
        {list.length === 0 && !decisions.error && <EmptyState icon="gavel" title="No decisions recorded" description="Record what was decided and why, so the reasoning isn't lost." />}
        <ul className="space-y-2">
          {list.map((d) => (
            <li key={d.id} className="rounded-md border border-border bg-card p-3">
              <div className="flex items-center gap-2">
                <h2 className="flex-1 text-sm font-medium text-foreground">{d.title}</h2>
                <span className="text-xs text-muted-foreground capitalize">{d.status}</span>
              </div>
              <p className="text-xs text-muted-foreground">{d.decidedByName} on {d.decidedOn}{d.meetingTitle ? ` in “${d.meetingTitle}”` : ''}</p>
              {d.rationale && <p className="mt-1 text-xs text-foreground">{d.rationale}</p>}
              {(d.followedBy.length > 0 || d.hiddenTaskCount > 0) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Followed by: {d.followedBy.map((t) => `${t.key} ${t.title}`).join(', ')}{d.hiddenTaskCount > 0 ? ` and ${d.hiddenTaskCount} you can't open` : ''}
                </p>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="max-w-xl space-y-2">
          <div className="space-y-1"><Label htmlFor="dec-title">Decision</Label><Input id="dec-title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="dec-why">Why</Label><Textarea id="dec-why" value={why} onChange={(e) => setWhy(e.target.value)} /></div>
          <Button type="submit" size="sm" disabled={!title.trim()}>Record decision</Button>
        </form>
      </div>
    </div>
  );
}
