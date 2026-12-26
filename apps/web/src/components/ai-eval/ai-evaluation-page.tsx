'use client';

import { useState } from 'react';
import { Badge, Button, Card, Heading, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getEvals, runEvals, type EvalRun } from '@/lib/maintenance';
import { useData } from '@/lib/use-data';

const pct = (v: number | null) => (v === null || v === undefined ? 'n/a' : `${Math.round(v * 100)}%`);

/** Admin → AI evaluation: how well the configured model stays grounded, cites its sources and uses tools, on fixed made-up cases. */
export function AiEvaluationPage() {
  const overview = useData('ai-evals', () => getEvals(), undefined);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<EvalRun | null>(null);
  const history = Array.isArray(overview.data?.history) ? overview.data.history : [];
  const cases = Array.isArray(overview.data?.cases) ? overview.data.cases : [];
  const current = shown ?? history[0] ?? null;

  const run = async () => {
    setBusy(true);
    try {
      setShown(await runEvals());
      void overview.reload();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="AI evaluation"
      actions={<Button size="sm" disabled={busy} onClick={() => void run()}>{busy ? 'Running…' : 'Run evaluation'}</Button>}>
        {overview.error && <p role="alert" className="text-sm text-destructive">{overview.error}</p>}
        <p className="text-xs text-muted-foreground">{cases.length} fixed cases with made-up sources, so no company data is sent to a model. A run makes about 15 model calls and counts against your AI budget. Scores come from word matching, so a low score is a prompt to look, not a verdict.</p>
        {!current && (
          <Card>
            <section aria-label="Cases to run" className="space-y-3">
              <div>
                <Heading size="section">No evaluation has been run yet.</Heading>
                <p className="text-sm text-muted-foreground">Run evaluation tries the configured model on these cases and scores each answer.</p>
              </div>
              {cases.length > 0 && (
                <ul aria-label="Cases" className="divide-y divide-border rounded-md border border-border">
                  {cases.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <Badge variant="neutral">{c.kind === 'tools' ? 'Tool use' : 'Grounded answer'}</Badge>
                      <span className="text-foreground">{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </Card>
        )}
        {current && (
          <section aria-label="Latest result" className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Score label="Cases passed" value={`${current.passed} of ${current.total}`} />
              <Score label="Groundedness" value={pct(current.groundedness)} />
              <Score label="Citation accuracy" value={pct(current.citationAccuracy)} />
              <Score label="Tool behaviour" value={pct(current.toolBehaviour)} />
            </div>
            <p className="text-xs text-muted-foreground">Model: {current.route || 'unknown'}. Run by {current.startedBy} on {new Date(current.createdAt).toLocaleString()}. {current.modelCalls} model calls.</p>
            <ul aria-label="Cases" className="space-y-2">
              {current.cases.map((c) => (
                <li key={c.id} className="rounded-md border border-border p-3 text-sm">
                  <p className="flex flex-wrap items-center gap-2 text-foreground"><Badge variant={c.passed ? 'success' : 'danger'}>{c.passed ? 'Passed' : 'Failed'}</Badge><span className="font-semibold">{c.title}</span></p>
                  {c.notes.map((n) => <p key={n} className="mt-1 text-destructive">{n}</p>)}
                  {c.answer && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">Answer: {c.answer}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {history.length > 1 && (
          <section aria-label="Earlier runs">
            <Heading size="section" className="mb-1">Earlier runs</Heading>
            <ul className="space-y-1">
              {history.map((h) => (
                <li key={h.id}>
                  <button type="button" className="text-sm underline" onClick={() => setShown(h)}>
                    {new Date(h.createdAt).toLocaleString()}: {h.passed} of {h.total} passed, grounded {pct(h.groundedness)}, cited {pct(h.citationAccuracy)}, tools {pct(h.toolBehaviour)} ({h.route})
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Page>
  );
}

function Score({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold text-foreground">{value}</p>
    </div>
  );
}
