'use client';

import { useState } from 'react';
import { Button, Dropdown, EmptyState, FormRow, Icon, Input, Page } from '@company-brain/design-system';

import { rows } from '@/components/records/parts';
import { listDecisions, type Decision } from '@/lib/planning';
import { useData } from '@/lib/use-data';

import { DECISION_STATUS, DecisionCard, DecisionForm } from './decision-parts';

/** Knowledge → Decisions: what was decided, by whom, when, why, and the work that followed. */
export function DecisionsPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const decisions = useData(`decisions-${q.trim()}`, () => listDecisions(q.trim()), []);
  const [open, setOpen] = useState<Decision | 'new' | null>(null);
  const all = rows(decisions.data);
  const shown = all.filter((d) => !status || d.status === status);
  const searching = !!q.trim() || !!status;
  return (
    <Page
      title="Decisions"
      description="What was decided and why, so the reasoning isn't lost."
      actions={<Button size="sm" onClick={() => setOpen('new')}><Icon name="add" size={16} /> Record a decision</Button>}
    >
      {(all.length > 0 || searching) && (
        <FormRow className="gap-2">
          <Input type="search" aria-label="Search decisions" placeholder="Search decisions" className="w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />
          <Dropdown aria-label="Status" className="w-44" value={status} onChange={setStatus} options={[{ value: '', label: 'Status: all' }, ...Object.entries(DECISION_STATUS).map(([value, label]) => ({ value, label }))]} />
        </FormRow>
      )}
      {decisions.error && <p role="alert" className="text-sm text-destructive">{decisions.error}</p>}
      {decisions.data && shown.length === 0 && (searching
        ? <p className="text-sm text-muted-foreground">No decision matches.</p>
        : <EmptyState icon="gavel" title="No decisions recorded" description="Record what was decided and why, here or in a meeting." cta={{ label: 'Record a decision', onClick: () => setOpen('new') }} />)}
      <ul className="space-y-3">
        {shown.map((d) => <DecisionCard key={d.id} decision={d} replaces={all.find((x) => x.id === d.supersedes)?.title} onEdit={() => setOpen(d)} />)}
      </ul>
      {open && <DecisionForm decision={open === 'new' ? undefined : open} earlier={all} onClose={() => setOpen(null)} onSaved={decisions.reload} />}
    </Page>
  );
}
