'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  addRisk,
  HEALTH_LABEL,
  listReports,
  listRisks,
  postReport,
  saveAsTemplate,
  updateRisk,
  type Health,
} from '@/lib/portfolios';
import { useData } from '@/lib/use-data';
import { canEdit, type Project } from '@/lib/work';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const LEVEL = ['', 'Low', 'Medium', 'High'];

/** A project's risks and status reports, and a way to save it as a template. */
export function ProjectHealth({ project }: { project: Project }) {
  const risks = useData(`risks-${project.id}`, () => listRisks(project.id), []);
  const reports = useData(`reports-${project.id}`, () => listReports(project.id), []);
  const editable = canEdit(project.access) && !project.archived;
  const [title, setTitle] = useState('');
  const [likelihood, setLikelihood] = useState(2);
  const [impact, setImpact] = useState(2);
  const [health, setHealth] = useState<Health>('on_track');
  const [summary, setSummary] = useState('');
  const [tpl, setTpl] = useState('');
  const riskRows = Array.isArray(risks.data) ? risks.data : [];
  const reportRows = Array.isArray(reports.data) ? reports.data : [];

  async function run(p: Promise<unknown>, done?: () => void) {
    try {
      await p;
      done?.();
      void risks.reload();
      void reports.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <section aria-label="Risks and status" className="border-t border-border p-4">
      <h2 className="text-sm text-foreground">Risks and status</h2>
      <div className="mt-3 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-xs text-foreground">Risks</h3>
          <ul className="mt-2 divide-y divide-border rounded border border-border">
            {riskRows.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                <span className="w-6 text-muted-foreground" title="Likelihood times impact">{r.score}</span>
                <span className="min-w-0 flex-1 truncate text-foreground">{r.title}</span>
                <span className="text-muted-foreground">{LEVEL[r.likelihood]} likelihood, {LEVEL[r.impact]} impact</span>
                {editable ? (
                  <select aria-label={`Status of ${r.title}`} className={`${field} w-28`} value={r.status} onChange={(e) => void run(updateRisk(r.id, { status: e.target.value }))}>
                    <option value="open">Open</option>
                    <option value="mitigating">Mitigating</option>
                    <option value="closed">Closed</option>
                  </select>
                ) : (
                  <span className="capitalize text-foreground">{r.status}</span>
                )}
              </li>
            ))}
            {riskRows.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No risks logged.</li>}
          </ul>
          {editable && (
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(addRisk(project.id, { title, likelihood, impact }), () => setTitle('')); }}>
              <div className="min-w-40 flex-1"><Label htmlFor="risk-title">New risk</Label><Input id="risk-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div><Label htmlFor="risk-l">Likelihood</Label>
                <select id="risk-l" className={field} value={likelihood} onChange={(e) => setLikelihood(Number(e.target.value))}>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVEL[n]}</option>)}</select></div>
              <div><Label htmlFor="risk-i">Impact</Label>
                <select id="risk-i" className={field} value={impact} onChange={(e) => setImpact(Number(e.target.value))}>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVEL[n]}</option>)}</select></div>
              <Button size="sm" type="submit">Add risk</Button>
            </form>
          )}
        </div>
        <div>
          <h3 className="text-xs text-foreground">Status reports</h3>
          <ul className="mt-2 space-y-2">
            {reportRows.map((r) => (
              <li key={r.id} className="rounded border border-border px-3 py-2 text-xs">
                <span className="text-foreground">{HEALTH_LABEL[r.health]}</span>
                <span className="text-muted-foreground"> · {r.authorName} · {new Date(r.createdAt).toLocaleDateString()}</span>
                <p className="mt-1 text-body">{r.summary}</p>
              </li>
            ))}
            {reportRows.length === 0 && <li className="text-xs text-muted-foreground">No status reports yet.</li>}
          </ul>
          {editable && (
            <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); void run(postReport(project.id, health, summary), () => setSummary('')); }}>
              <div><Label htmlFor="rep-health">Health</Label>
                <select id="rep-health" className={field} value={health} onChange={(e) => setHealth(e.target.value as Health)}>
                  {(Object.keys(HEALTH_LABEL) as Health[]).map((h) => <option key={h} value={h}>{HEALTH_LABEL[h]}</option>)}
                </select></div>
              <div><Label htmlFor="rep-summary">Summary</Label><Input id="rep-summary" required maxLength={5000} value={summary} onChange={(e) => setSummary(e.target.value)} /></div>
              <Button size="sm" type="submit">Post report</Button>
            </form>
          )}
          {editable && (
            <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(saveAsTemplate(project.id, tpl), () => { setTpl(''); toast('Saved as a template.'); }); }}>
              <div className="flex-1"><Label htmlFor="tpl-name">Save as a template</Label><Input id="tpl-name" required maxLength={120} placeholder="Template name" value={tpl} onChange={(e) => setTpl(e.target.value)} /></div>
              <Button size="sm" type="submit" variant="secondary">Save</Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
