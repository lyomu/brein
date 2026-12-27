'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormRow,
  FormStack,
  Icon,
  Input,
  List,
  ListRow,
  Section,
  Textarea,
  toast,
  type BadgeVariant,
} from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { FormattedText } from '@/components/formatted-text';
import { client, errorMessage, unwrap } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addRisk, deleteRisk, HEALTH_LABEL, listReports, listRisks, postReport, riskHistory, updateRisk, type Health, type Risk, type RiskEvent } from '@/lib/portfolios';
import { sampleMembers } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';
import { canEdit, type Project } from '@/lib/work';

const LEVEL = ['', 'Low', 'Medium', 'High'];
const LEVELS = [1, 2, 3].map((n) => ({ value: n, label: LEVEL[n]! }));
const RISK_STATUS: Record<Risk['status'], string> = { open: 'Open', mitigating: 'Mitigating', closed: 'Closed' };
export const HEALTH_TONE: Record<Health, BadgeVariant> = { on_track: 'success', at_risk: 'warning', off_track: 'danger' };
const blankRisk = { title: '', description: '', likelihood: 2, impact: 2, mitigation: '', ownerId: '' };

const FIELD: Record<string, string> = { title: 'the title', likelihood: 'likelihood', impact: 'impact', status: 'status', owner: 'the owner', description: 'the details', mitigation: 'the plan' };

/** What one risk event says, after the person's name: "raised status from Open to Mitigating". */
export function describeRiskEvent(e: RiskEvent): string {
  if (e.action === 'risk.created') return 'logged the risk';
  if (e.action === 'risk.deleted') return 'deleted the risk';
  const changes = Array.isArray(e.details.changes) ? (e.details.changes as { field?: string; from?: unknown; to?: unknown }[]) : [];
  if (!changes.length) return 'edited the risk';
  return changes.map((c) => {
    const field = String(c.field ?? '');
    const label = FIELD[field] ?? field;
    if (field === 'description' || field === 'mitigation') return `updated ${label}`;
    const word = (v: unknown) => (v == null || v === '' ? '' : field === 'status' ? RISK_STATUS[v as Risk['status']] ?? String(v) : field === 'likelihood' || field === 'impact' ? LEVEL[Number(v)] ?? String(v) : String(v));
    const from = word(c.from), to = word(c.to);
    if (!to) return `cleared ${label}`;
    return from ? `changed ${label} from ${from} to ${to}` : `set ${label} to ${to}`;
  }).join(', ');
}

/** A risk's history: who logged it and every change since, newest first. Anyone who can open the project reads it. */
function RiskHistory({ risk, onClose }: { risk: Risk | null; onClose: () => void }) {
  const history = useData(risk ? `risk-history-${risk.id}` : null, () => riskHistory(risk!.id), []);
  const rows = Array.isArray(history.data) ? history.data : [];
  return (
    <Dialog open={risk !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>History of “{risk?.title}”</DialogTitle>
          <DialogDescription>Every change to this risk, newest first.</DialogDescription>
        </DialogHeader>
        {history.error ? (
          <p role="alert" className="py-4 text-sm text-destructive">{history.error}</p>
        ) : history.data === null ? (
          <p className="py-4 text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No changes recorded yet.</p>
        ) : (
          <ol aria-label="Risk history" className="max-h-80 space-y-3 overflow-y-auto py-4">
            {rows.map((e) => (
              <li key={e.id} className="text-sm">
                <span className="font-medium">{e.actorName}</span> {describeRiskEvent(e)}
                <span className="block text-xs text-muted-foreground">{shortDate(e.at)}</span>
              </li>
            ))}
          </ol>
        )}
        <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A project's risks, worst first, and its status reports, newest first. */
export function ProjectHealth({ project, onReported }: { project: Project; onReported?: () => void }) {
  const risks = useData(`risks-${project.id}`, () => listRisks(project.id), []);
  const reports = useData(`reports-list-${project.id}`, () => listReports(project.id), []);
  const [editing, setEditing] = useState<Risk | 'new' | null>(null);
  const [historyOf, setHistoryOf] = useState<Risk | null>(null);
  const members = useData(editing ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [risk, setRisk] = useState(blankRisk);
  const [reporting, setReporting] = useState(false);
  const [health, setHealth] = useState<Health>('on_track');
  const [summary, setSummary] = useState('');
  const editable = canEdit(project.access) && !project.archived;
  const closedLast = (r: Risk) => (r.status === 'closed' ? 1 : 0);
  const riskRows = (Array.isArray(risks.data) ? [...risks.data] : []).sort((a, b) => closedLast(a) - closedLast(b) || b.score - a.score);
  const reportRows = Array.isArray(reports.data) ? reports.data : [];
  const people = (Array.isArray(members.data) ? members.data : []).filter((m) => m.kind === 'member' && m.status === 'active').map((m) => ({ value: m.membershipId, label: m.name }));
  const set = (patch: Partial<typeof blankRisk>) => setRisk((r) => ({ ...r, ...patch }));

  function start(r: Risk | 'new') {
    setRisk(r === 'new' ? blankRisk : { title: r.title, description: r.description, likelihood: r.likelihood, impact: r.impact, mitigation: r.mitigation, ownerId: r.ownerId ?? '' });
    setEditing(r);
  }
  async function run(p: Promise<unknown>, done?: () => void) {
    try {
      await p;
      done?.();
      await Promise.all([risks.reload(), reports.reload()]);
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <>
      <Section title="Risks" aria-label="Risks" description="Scored by likelihood times impact, from 1 to 9."
        actions={editable && <Button variant="secondary" size="sm" onClick={() => start('new')}><Icon name="add" size={16} /> Add risk</Button>}>
        {riskRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No risks logged.</p>
        ) : (
          <List>
            {riskRows.map((r) => (
              <ListRow
                key={r.id}
                leading={<Badge variant={r.status === 'closed' ? 'neutral' : r.score >= 6 ? 'danger' : r.score >= 3 ? 'warning' : 'neutral'}><span className="sr-only">Score </span>{r.score}</Badge>}
                title={editable ? <button type="button" onClick={() => start(r)} className="max-w-full truncate rounded text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring">{r.title}</button> : r.title}
                detail={`${LEVEL[r.likelihood]} likelihood, ${LEVEL[r.impact]!.toLowerCase()} impact${r.ownerName ? ` · ${r.ownerName}` : ''}`}
                actions={
                  <span className="flex items-center gap-1">
                    {editable ? (
                      <Dropdown aria-label={`Status of ${r.title}`} size="sm" className="w-32" value={r.status} onChange={(status) => void run(updateRisk(r.id, { status }))} options={Object.entries(RISK_STATUS).map(([value, label]) => ({ value, label }))} />
                    ) : (
                      <span className="text-xs text-muted-foreground">{RISK_STATUS[r.status]}</span>
                    )}
                    <Button variant="ghost" size="sm" aria-label={`History of ${r.title}`} title="History" onClick={() => setHistoryOf(r)}><Icon name="history" size={16} /></Button>
                  </span>
                }
              />
            ))}
          </List>
        )}
      </Section>

      <Section title="Status reports" aria-label="Status reports"
        actions={editable && <Button variant="secondary" size="sm" onClick={() => setReporting(true)}><Icon name="add" size={16} /> Post report</Button>}>
        {reportRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No status reports yet.</p>
        ) : (
          <List>
            {reportRows.map((r) => (
              <li key={r.id} className="space-y-2 px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant={HEALTH_TONE[r.health]} dot>{HEALTH_LABEL[r.health]}</Badge> {r.authorName} · {shortDate(r.createdAt)}</p>
                <FormattedText text={r.summary} className="max-w-prose" />
              </li>
            ))}
          </List>
        )}
      </Section>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent size="sm">
          <form onSubmit={(e) => {
            e.preventDefault();
            const body = { ...risk, ownerId: risk.ownerId || undefined };
            void run(editing === 'new' ? addRisk(project.id, body) : updateRisk((editing as Risk).id, body), () => setEditing(null));
          }}>
            <DialogHeader>
              <DialogTitle>{editing === 'new' ? 'Add a risk' : 'Edit risk'}</DialogTitle>
              <DialogDescription>Something that could stop the project from going to plan.</DialogDescription>
            </DialogHeader>
            <FormStack className="py-4">
              <Field id="risk-title" label="Risk"><Input id="risk-title" required autoFocus maxLength={200} value={risk.title} onChange={(e) => set({ title: e.target.value })} /></Field>
              <Field id="risk-description" label="Details"><Textarea id="risk-description" rows={2} value={risk.description} onChange={(e) => set({ description: e.target.value })} /></Field>
              <FormRow>
                <Field id="risk-l" label="Likelihood" className="flex-1"><Dropdown id="risk-l" value={risk.likelihood} onChange={(v) => set({ likelihood: Number(v) })} options={LEVELS} /></Field>
                <Field id="risk-i" label="Impact" className="flex-1"><Dropdown id="risk-i" value={risk.impact} onChange={(v) => set({ impact: Number(v) })} options={LEVELS} /></Field>
              </FormRow>
              <Field id="risk-mitigation" label="What we're doing about it"><Textarea id="risk-mitigation" rows={2} value={risk.mitigation} onChange={(e) => set({ mitigation: e.target.value })} /></Field>
              <Field id="risk-owner" label="Owner"><PersonSelect id="risk-owner" value={risk.ownerId} onChange={(ownerId) => set({ ownerId })} people={people.map((p) => ({ membershipId: p.value, name: p.label }))} noneLabel={editing !== 'new' && editing?.ownerId ? undefined : 'No owner'} /></Field>
            </FormStack>
            <DialogFooter>
              {editing !== 'new' && editing && (
                <Button type="button" variant="ghost" className="mr-auto" onClick={() => window.confirm(`Delete “${editing.title}”?`) && void run(deleteRisk(editing.id), () => setEditing(null))}>Delete</Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={!risk.title.trim()}>{editing === 'new' ? 'Add risk' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RiskHistory key={historyOf?.id ?? 'none'} risk={historyOf} onClose={() => setHistoryOf(null)} />

      <Dialog open={reporting} onOpenChange={setReporting}>
        <DialogContent size="sm">
          <form onSubmit={(e) => { e.preventDefault(); void run(postReport(project.id, health, summary), () => { setSummary(''); setReporting(false); onReported?.(); }); }}>
            <DialogHeader>
              <DialogTitle>Post a status report</DialogTitle>
              <DialogDescription>Everyone who can open the project can read it.</DialogDescription>
            </DialogHeader>
            <FormStack className="py-4">
              <Field id="rep-health" label="Health"><Dropdown id="rep-health" value={health} onChange={(v) => setHealth(v as Health)} options={Object.entries(HEALTH_LABEL).map(([value, label]) => ({ value, label }))} /></Field>
              <Field id="rep-summary" label="Summary"><Textarea id="rep-summary" required rows={6} maxLength={5000} placeholder="What changed, what's next, and what's in the way" value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
            </FormStack>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setReporting(false)}>Cancel</Button>
              <Button type="submit" disabled={!summary.trim()}>Post report</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
