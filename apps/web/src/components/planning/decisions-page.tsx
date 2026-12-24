'use client';

import { useState } from 'react';
import { Button, EmptyState, Field, Heading, Input, Label, Page, Textarea, toast } from '@company-brain/design-system';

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
    <Page title="Decisions"
      actions={<div className="w-56">
          <Label htmlFor="decision-search" className="sr-only">Search decisions</Label>
          <Input id="decision-search" placeholder="Search decisions" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>}>
        {decisions.error && <p role="alert" className="text-sm text-destructive">{decisions.error}</p>}
        {list.length === 0 && !decisions.error && <EmptyState icon="gavel" title="No decisions recorded" description="Record what was decided and why, so the reasoning isn't lost." />}
        <ul className="space-y-2">
          {list.map((d) => (
            <li key={d.id} className="rounded-md border border-border bg-card p-3">
              <div className="flex items-center gap-2">
                <Heading size="section" className="flex-1">{d.title}</Heading>
                <span className="text-xs text-muted-foreground capitalize">{d.status}</span>
              </div>
              <p className="text-xs text-muted-foreground">{d.decidedByName} on {d.decidedOn}{d.meetingTitle ? ` in “${d.meetingTitle}”` : ''}</p>
              {d.rationale && <p className="mt-1 text-sm text-foreground">{d.rationale}</p>}
              {(d.followedBy.length > 0 || d.hiddenTaskCount > 0) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Followed by: {d.followedBy.map((t) => `${t.key} ${t.title}`).join(', ')}{d.hiddenTaskCount > 0 ? ` and ${d.hiddenTaskCount} you can't open` : ''}
                </p>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="max-w-xl space-y-2">
          <Field id="dec-title" label="Decision"><Input id="dec-title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field id="dec-why" label="Why"><Textarea id="dec-why" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={!title.trim()}>Record decision</Button>
        </form>
      </Page>
  );
}
