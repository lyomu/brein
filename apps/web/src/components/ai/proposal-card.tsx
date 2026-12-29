'use client';

import { useState } from 'react';
import { Button, Checkbox, cn, Icon, Input, StatusChip, Textarea, toast, type StatusDefinition } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import Link from '@/lib/nav';
import {
  decideProposal,
  editProposal,
  finishProposal,
  withdrawProposal,
  type Proposal,
  type ProposalStep,
  type StepEdit,
} from '@/lib/proposals';
import { client, unwrap } from '@/lib/api';
import { cancelOrder, deleteClientDocument, deleteContact, deleteCrmInvoice, deleteHistory, deleteQuote } from '@/lib/business';
import { cancelLeave, withdrawExpense } from '@/lib/operations';
import { DocumentText } from '@/components/business/client-documents';
import { deleteEvent } from '@/lib/calendar';
import { discardDraft } from '@/lib/mail';
import { deleteTask, deleteTaskComment } from '@/lib/work';

const UNDONE: Record<string, string> = {
  task: 'Moved the task to the trash.',
  comment: 'Removed the comment.',
  mail_draft: 'Discarded the draft.',
  event: 'Removed the event.',
  contact: 'Removed the contact.',
  customer_history: 'Removed it from the history.',
  quote: 'Deleted the draft quote.',
  page: 'Moved the page to the trash.',
  client_document: 'Deleted the document and its draft contract.',
  leave: 'Cancelled the leave request.',
  expense: 'Withdrew the claim.',
  purchase_order: 'Cancelled the purchase order.',
  crm_invoice: 'Deleted the draft invoice.',
};

const STATUSES: StatusDefinition[] = [
  { key: 'waiting', label: 'Waiting for approval', tone: 'info' },
  { key: 'running', label: 'Running', tone: 'info' },
  { key: 'unknown', label: 'Not sure it happened', tone: 'warning' },
  { key: 'done', label: 'Done', tone: 'success' },
  { key: 'failed', label: 'Failed', tone: 'danger' },
  { key: 'rejected', label: 'Turned down', tone: 'neutral' },
  { key: 'expired', label: 'Expired', tone: 'neutral' },
  { key: 'withdrawn', label: 'Withdrawn', tone: 'neutral' },
];

const STEP_ICON: Record<ProposalStep['status'], string> = {
  waiting: 'radio_button_unchecked',
  done: 'check_circle',
  failed: 'error',
  skipped: 'remove_circle_outline',
  unknown: 'help',
};

/**
 * An approval card (AA-2, ADR 0054): every field and the full text of each change, who approves and
 * in what order, and edit, approve and reject for the person whose turn it is. Nothing happens until
 * everyone has approved; then it runs once, as the person who asked.
 */
export function ProposalCard({ proposal, onChange, headingLevel = 'h3' }: {
  proposal: Proposal;
  onChange: (p: Proposal) => void;
  headingLevel?: 'h2' | 'h3';
}) {
  const p = proposal;
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, StepEdit>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const Heading = headingLevel;
  const many = p.steps.length > 1;
  const title = p.agentName ? `${p.agentName} proposes` : `Proposed by AI for ${p.askerName}`;

  function startEdit() {
    setDrafts(Object.fromEntries(p.steps.map((s) => [s.position, {
      position: s.position,
      included: s.included,
      input: Object.fromEntries(s.fields.filter((f) => f.editable).map((f) => [f.key, f.value])),
    }])));
    setEditing(true);
  }

  async function run(label: string, action: () => Promise<Proposal>) {
    setBusy(label);
    try {
      onChange(await action());
      setEditing(false);
      setRejecting(false);
      setComment('');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function undo(step: ProposalStep) {
    if (!step.undo) return;
    try {
      if (step.undo.kind === 'task') await deleteTask(step.undo.id);
      else if (step.undo.kind === 'comment') await deleteTaskComment(step.undo.id);
      else if (step.undo.kind === 'mail_draft') await discardDraft(step.undo.id);
      else if (step.undo.kind === 'event') await deleteEvent(step.undo.id);
      else if (step.undo.kind === 'quote') await deleteQuote(step.undo.id);
      else if (step.undo.kind === 'client_document') await deleteClientDocument(step.undo.id);
      else if (step.undo.kind === 'leave') await cancelLeave(step.undo.id);
      else if (step.undo.kind === 'expense') await withdrawExpense(step.undo.id);
      else if (step.undo.kind === 'purchase_order') await cancelOrder(step.undo.id, 'Undone from the AI card.');
      else if (step.undo.kind === 'crm_invoice') await deleteCrmInvoice(step.undo.id);
      else if (step.undo.kind === 'page') await unwrap(client.DELETE('/api/v1/wiki/pages/{id}', { params: { path: { id: step.undo.id } } }));
      else if (step.undo.kind === 'contact' || step.undo.kind === 'customer_history') {
        // Recorded as "<customer id>:<id>".
        const [customer = '', item = ''] = step.undo.id.split(':');
        await (step.undo.kind === 'contact' ? deleteContact(customer, item) : deleteHistory(customer, item));
      } else return;
      toast.success(UNDONE[step.undo.kind] ?? 'Undone.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <section aria-label={`Approval card: ${p.summary}`} className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-card">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Heading className="text-sm font-semibold text-foreground">{p.summary}</Heading>
          <p className="text-xs text-muted-foreground">{title}. Nothing happens until it’s approved.</p>
        </div>
        <StatusChip status={p.status} statuses={STATUSES} />
      </header>

      <ol className="space-y-3" aria-label="Changes">
        {p.steps.map((s) => {
          const draft = drafts[s.position];
          const included = editing && draft ? draft.included : s.included;
          return (
            <li key={s.id} className={cn('rounded-md border border-border p-3', !included && 'opacity-60')}>
              <div className="flex flex-wrap items-center gap-2">
                <Icon name={STEP_ICON[s.status]} size={18} className="text-muted-foreground" />
                <p className="flex-1 text-sm font-medium text-foreground">
                  {many && <span className="text-muted-foreground">{s.position}. </span>}
                  {s.title}
                  {!s.included && <span className="ml-2 text-xs font-normal text-muted-foreground">Left out</span>}
                </p>
                {editing && draft && many && (
                  <label className="flex items-center gap-2 text-xs text-body">
                    <Checkbox
                      checked={draft.included}
                      onCheckedChange={(v) => setDrafts((d) => ({ ...d, [s.position]: { ...draft, included: v === true } }))}
                    />
                    Include
                  </label>
                )}
              </div>
              <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[10rem_1fr]">
                {s.fields.map((f) => {
                  const id = `p-${p.id}-${s.position}-${f.key}`;
                  return (
                    <div key={f.key} className="contents">
                      <dt className="text-muted-foreground">
                        {editing && f.editable ? <label htmlFor={id}>{f.label}</label> : f.label}
                      </dt>
                      <dd className="m-0 min-w-0">
                        {editing && f.editable && draft ? (
                          f.multiline ? (
                            <Textarea id={id} rows={4} value={draft.input[f.key] ?? ''}
                              onChange={(e) => setDrafts((d) => ({ ...d, [s.position]: { ...draft, input: { ...draft.input, [f.key]: e.target.value } } }))} />
                          ) : (
                            <Input id={id} value={draft.input[f.key] ?? ''}
                              onChange={(e) => setDrafts((d) => ({ ...d, [s.position]: { ...draft, input: { ...draft.input, [f.key]: e.target.value } } }))} />
                          )
                        ) : (
                          <span className={cn('whitespace-pre-wrap break-words', f.value ? 'text-foreground' : 'text-muted-foreground')}>
                            {f.display ?? (f.value || 'None')}
                          </span>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {s.recipients.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs font-medium text-muted-foreground">Reaches</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Who this reaches">
                    {s.recipients.map((r, i) => (
                      <li
                        key={`${r.address ?? r.name}-${i}`}
                        className={cn(
                          'rounded-md px-2 py-0.5 text-xs',
                          r.outside ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-secondary text-foreground',
                        )}
                      >
                        {r.name}
                        {r.address && r.address !== r.name && <span className="text-muted-foreground"> · {r.address}</span>}
                        {r.outside && <span className="font-medium"> · outside the company</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {s.preview && s.status === 'waiting' && (
                <details className="mt-2" open>
                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground">The document as it will be saved</summary>
                  <DocumentText body={s.preview} />
                </details>
              )}
              {s.warning && s.status === 'waiting' && <p className="mt-2 text-xs text-muted-foreground">{s.warning}</p>}
              {(s.outcome || s.link) && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  {s.outcome && <span className={cn(s.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{s.outcome}</span>}
                  {s.link && <Link href={s.link} className="font-medium text-primary hover:underline">Open</Link>}
                  {s.canUndo && <Button size="sm" variant="ghost" className="h-6 px-2" onClick={() => void undo(s)}>Undo</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Who approves</p>
        <ol className="space-y-1 text-sm">
          {p.approvals.map((a) => (
            <li key={a.position} className="flex flex-wrap items-center gap-2">
              <Icon
                name={a.decision === 'approved' ? 'check_circle' : a.decision === 'rejected' ? 'cancel' : a.current ? 'pending' : 'radio_button_unchecked'}
                size={16}
                className={a.decision === 'approved' ? 'text-success' : a.decision === 'rejected' ? 'text-destructive' : 'text-muted-foreground'}
              />
              <span className="text-foreground">{a.name ?? 'An owner'}</span>
              <span className="text-muted-foreground">· {a.reason}</span>
              {a.current && <span className="text-xs font-medium text-primary">Waiting</span>}
              {a.comment && <span className="w-full pl-6 text-xs text-muted-foreground">“{a.comment}”</span>}
            </li>
          ))}
        </ol>
      </div>

      {p.status === 'unknown' && (
        <p role="status" className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
          We don’t know if this happened: it stopped while running. Changes that are safe to finish can be checked and finished. Anything else was not run again.
        </p>
      )}
      {p.outcome && p.status !== 'done' && <p className="text-sm text-muted-foreground">{p.outcome}</p>}

      {p.outside && p.canDecide && !editing && !rejecting && (
        <label className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
          <Checkbox className="mt-0.5" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} />
          <span>This goes to people outside the company. I’ve checked who it goes to and the full text.</span>
        </label>
      )}

      {rejecting && (
        <div className="space-y-2">
          <label htmlFor={`reject-${p.id}`} className="text-xs font-medium text-muted-foreground">Why (optional)</label>
          <Textarea id={`reject-${p.id}`} rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <Button loading={busy === 'save'} onClick={() => void run('save', () => editProposal(p.id, p.version, Object.values(drafts)))}>Save changes</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </>
        ) : rejecting ? (
          <>
            <Button variant="danger" loading={busy === 'reject'} onClick={() => void run('reject', () => decideProposal(p.id, false, p.version, comment))}>Turn down</Button>
            <Button variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
          </>
        ) : (
          <>
            {p.canDecide && (
              <Button
                loading={busy === 'approve'}
                disabled={p.outside && !confirmed}
                onClick={() => void run('approve', () => decideProposal(p.id, true, p.version, undefined, p.outside && confirmed))}
              >
                {p.approvals.filter((a) => !a.decision).length > 1 ? 'Approve and send on' : 'Approve'}
              </Button>
            )}
            {p.canEdit && <Button variant="secondary" onClick={startEdit}>Edit</Button>}
            {p.canDecide && <Button variant="ghost" onClick={() => setRejecting(true)}>Turn down</Button>}
            {p.canWithdraw && <Button variant="ghost" loading={busy === 'withdraw'} onClick={() => void run('withdraw', () => withdrawProposal(p.id))}>Withdraw</Button>}
            {p.canFinish && <Button variant="secondary" loading={busy === 'finish'} onClick={() => void run('finish', () => finishProposal(p.id))}>Check and finish</Button>}
          </>
        )}
      </div>
      {p.status === 'waiting' && (
        <p className="text-xs text-muted-foreground">Expires {new Date(p.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.</p>
      )}
    </section>
  );
}
