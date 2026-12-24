'use client';

import { useState } from 'react';
import { Button, Dropdown, Field, Heading, Input, toast } from '@company-brain/design-system';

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
      <Heading size="section">Risks and status</Heading>
      <div className="mt-3 grid gap-6 lg:grid-cols-2">
        <div>
          <Heading size="card">Risks</Heading>
          <ul className="mt-2 divide-y divide-border rounded border border-border">
            {riskRows.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="w-6 text-muted-foreground" title="Likelihood times impact">{r.score}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-foreground">{r.title}</span>
                  <span className="block text-xs text-muted-foreground">{LEVEL[r.likelihood]} likelihood, {LEVEL[r.impact]} impact</span>
                </span>
                {editable ? (
                  <Dropdown aria-label={`Status of ${r.title}`} size="sm" className="w-32 shrink-0" value={r.status} onChange={(v) => void run(updateRisk(r.id, { status: v }))} options={[{ value: 'open', label: 'Open' }, { value: 'mitigating', label: 'Mitigating' }, { value: 'closed', label: 'Closed' }]} />
                ) : (
                  <span className="capitalize text-foreground">{r.status}</span>
                )}
              </li>
            ))}
            {riskRows.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No risks logged.</li>}
          </ul>
          {editable && (
            <form className="mt-2 flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void run(addRisk(project.id, { title, likelihood, impact }), () => setTitle('')); }}>
              <Field id="risk-title" label="New risk" className="min-w-40 flex-1"><Input id="risk-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
              <Field id="risk-l" label="Likelihood">
                <Dropdown id="risk-l" value={likelihood} onChange={(v) => setLikelihood(Number(v))} options={[1, 2, 3].map((n) => ({ value: n, label: LEVEL[n] ?? String(n) }))} /></Field>
              <Field id="risk-i" label="Impact">
                <Dropdown id="risk-i" value={impact} onChange={(v) => setImpact(Number(v))} options={[1, 2, 3].map((n) => ({ value: n, label: LEVEL[n] ?? String(n) }))} /></Field>
              <Button size="sm" type="submit">Add risk</Button>
            </form>
          )}
        </div>
        <div>
          <Heading size="card">Status reports</Heading>
          <ul className="mt-2 space-y-2">
            {reportRows.map((r) => (
              <li key={r.id} className="rounded border border-border px-3 py-2 text-sm">
                <span className="text-foreground">{HEALTH_LABEL[r.health]}</span>
                <span className="text-muted-foreground"> · {r.authorName} · {new Date(r.createdAt).toLocaleDateString()}</span>
                <p className="mt-1 text-body">{r.summary}</p>
              </li>
            ))}
            {reportRows.length === 0 && <li className="text-xs text-muted-foreground">No status reports yet.</li>}
          </ul>
          {editable && (
            <form className="mt-2 space-y-5" onSubmit={(e) => { e.preventDefault(); void run(postReport(project.id, health, summary), () => setSummary('')); }}>
              <Field id="rep-health" label="Health">
                <Dropdown id="rep-health" value={health} onChange={(v) => setHealth(v as Health)} options={[...(Object.keys(HEALTH_LABEL) as Health[]).map((h) => ({ value: h, label: HEALTH_LABEL[h] }))]} /></Field>
              <Field id="rep-summary" label="Summary"><Input id="rep-summary" required maxLength={5000} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
              <Button size="sm" type="submit">Post report</Button>
            </form>
          )}
          {editable && (
            <form className="mt-4 flex items-end gap-4" onSubmit={(e) => { e.preventDefault(); void run(saveAsTemplate(project.id, tpl), () => { setTpl(''); toast('Saved as a template.'); }); }}>
              <Field id="tpl-name" label="Save as a template" className="flex-1"><Input id="tpl-name" required maxLength={120} placeholder="Template name" value={tpl} onChange={(e) => setTpl(e.target.value)} /></Field>
              <Button size="sm" type="submit" variant="secondary">Save</Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
