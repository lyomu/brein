'use client';

import Link from 'next/link';
import { Button, Heading } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { StatusBadge } from '@/components/records/parts';
import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { createDecision, updateDecision, type Decision } from '@/lib/planning';

const TONE: Record<Decision['status'], string> = { proposed: 'pending', decided: 'approved', superseded: 'closed' };
export const DECISION_STATUS: Record<Decision['status'], string> = { proposed: 'Proposed', decided: 'Decided', superseded: 'Replaced' };

export function DecisionStatus({ status }: { status: Decision['status'] }) {
  return <StatusBadge status={TONE[status] ?? status} label={DECISION_STATUS[status] ?? status} />;
}

/** Records a decision, or changes one. A new one may replace an earlier one, which is then marked as replaced. */
export function DecisionForm({ decision, meetingId, earlier = [], onClose, onSaved }: { decision?: Decision; meetingId?: string; earlier?: readonly Decision[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const replaceable = earlier.filter((d) => d.status !== 'superseded' && d.id !== decision?.id);
  return (
    <RecordForm
      title={decision ? 'Edit decision' : 'Record a decision'}
      submitLabel={decision ? 'Save' : 'Record decision'}
      initial={decision ? { title: decision.title, rationale: decision.rationale, status: decision.status } : { status: 'decided' }}
      fields={[
        { key: 'title', label: 'What was decided', required: true, maxLength: 300 },
        { key: 'rationale', label: 'Why', type: 'textarea', maxLength: 10000 },
        { key: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'decided', label: 'Decided' }, { value: 'proposed', label: 'Proposed, not settled yet' }, ...(decision ? [{ value: 'superseded', label: 'Replaced by a later one' }] : [])] },
        ...(!decision && replaceable.length > 0 ? [{ key: 'supersedes', label: 'Replaces', type: 'select', options: [{ value: '', label: 'Nothing' }, ...replaceable.map((d) => ({ value: d.id, label: d.title }))] } as FormFieldSpec] : []),
      ]}
      onSubmit={async (v) => {
        await (decision ? updateDecision(decision.id, { title: v.title, rationale: v.rationale, status: v.status }) : createDecision({ title: v.title ?? '', rationale: v.rationale, status: v.status, meetingId, supersedes: v.supersedes || undefined }));
        await onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function DecisionCard({ decision: d, replaces, onEdit }: { decision: Decision; replaces?: string; onEdit: () => void }) {
  return (
    <li className="space-y-2 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <Heading as="h2" size="card">{d.title}</Heading>
          <p className="mt-0.5 text-xs text-muted-foreground">{d.decidedByName}, {shortDate(d.decidedOn)}{d.meetingTitle && ` in “${d.meetingTitle}”`}{replaces && ` · replaces “${replaces}”`}</p>
        </div>
        <DecisionStatus status={d.status} />
        {d.canEdit && <Button size="sm" variant="ghost" aria-label={`Edit ${d.title}`} onClick={onEdit}>Edit</Button>}
      </div>
      {d.rationale && <FormattedText text={d.rationale} />}
      {(d.followedBy.length > 0 || d.hiddenTaskCount > 0) && (
        <p className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
          Followed by:
          {d.followedBy.map((t) => <Link key={t.taskId} href={`/work/tasks/${t.key}`} className="text-foreground hover:underline">{t.key} {t.title}</Link>)}
          {d.hiddenTaskCount > 0 && <span>{d.followedBy.length > 0 && 'and '}{d.hiddenTaskCount} you can&apos;t open</span>}
        </p>
      )}
    </li>
  );
}
