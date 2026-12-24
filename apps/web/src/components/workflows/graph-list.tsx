'use client';

import { Badge, Button, cn, Icon } from '@company-brain/design-system';

import { exitsOf, ordered, STEP_INFO, summary } from '@/lib/workflow-graph';
import type { Graph, Problem, StepType } from '@/lib/workflows';

/**
 * The steps as a numbered list, in reading order, with where each arrow goes. It edits the same
 * graph as the canvas and works by keyboard and screen reader.
 */
export function GraphList({ graph, selected, problems, names, onSelect, onAdd }: {
  graph: Graph; selected: string | null; problems: Problem[]; names: Record<string, string>; onSelect: (id: string) => void;
  onAdd: (type: StepType, after?: { id: string; exit: 'next' | 'yes' | 'no' | 'rejected' }) => void;
}) {
  const steps = ordered(graph);
  const number = new Map(steps.map((s, i) => [s.id, i + 1]));
  const where = (id?: string | null) => (id && number.has(id) ? `step ${number.get(id)}` : 'the end');

  return (
    <ol aria-label="Steps" className="space-y-3">
      {steps.map((s) => {
        const info = STEP_INFO[s.type];
        const issues = problems.filter((p) => p.stepId === s.id);
        return (
          <li key={s.id}>
            <div className={cn('rounded-lg border bg-card p-4', selected === s.id ? 'border-primary ring-1 ring-primary' : 'border-border', issues.length > 0 && 'border-destructive')}>
              <div className="flex flex-wrap items-start gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium text-foreground">{number.get(s.id)}</span>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Icon name={info.icon} size={14} /> {info.label}
                    {graph.start === s.id && <Badge variant="outline">First step</Badge>}
                    {issues.length > 0 && <Badge variant="danger">{issues.length === 1 ? '1 problem' : `${issues.length} problems`}</Badge>}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-foreground">{summary(s, names)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{exitsOf(s.type).map((e) => `${e.label}: ${where(s[e.key])}`).join(' · ')}</p>
                </div>
                <Button size="sm" variant={selected === s.id ? 'secondary' : 'outline'} aria-label={`Edit step ${number.get(s.id)}`} aria-pressed={selected === s.id} onClick={() => onSelect(s.id)}>Edit</Button>
              </div>
              {exitsOf(s.type).some((e) => !s[e.key]) && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
                  {exitsOf(s.type).filter((e) => !s[e.key]).map((e) => (
                    <AddMenu key={e.key} label={exitsOf(s.type).length > 1 ? `Add a step ${e.label.toLowerCase()}` : 'Add a step after'} onAdd={(t) => onAdd(t, { id: s.id, exit: e.key })} />
                  ))}
                </div>
              )}
            </div>
          </li>
        );
      })}
      {steps.length === 0 && (
        <li className="rounded-lg border border-dashed border-border p-6 text-center">
          <p className="mb-3 text-sm text-muted-foreground">No steps yet. Start with a check or an action.</p>
          <AddMenu label="Add the first step" onAdd={(t) => onAdd(t)} />
        </li>
      )}
    </ol>
  );
}

/** Buttons to add one of the four kinds of step. */
export function AddMenu({ label, onAdd }: { label: string; onAdd: (type: StepType) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}:</span>
      {(Object.keys(STEP_INFO) as StepType[]).map((t) => (
        <Button key={t} size="sm" variant="ghost" onClick={() => onAdd(t)}><Icon name={STEP_INFO[t].icon} size={16} /> {STEP_INFO[t].label}</Button>
      ))}
    </div>
  );
}
