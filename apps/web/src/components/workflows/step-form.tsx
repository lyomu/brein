'use client';

import { Button, Dropdown, Field, FormRow, FormStack, Icon, Input, Section, Textarea, type DropdownOption } from '@company-brain/design-system';

import { ACTIONS, conditionsOf, exitsOf, fieldLabel, OPS, STEP_INFO, summary, type Condition } from '@/lib/workflow-graph';
import type { Graph, Problem, Step } from '@/lib/workflows';

export interface StepChoices {
  people: readonly DropdownOption[];
  projects: readonly DropdownOption[];
  agents: readonly DropdownOption[];
  /** Facts the trigger provides, for checks and for {{field}} in texts. Empty when any field may come (a webhook). */
  fields: readonly string[];
  actions: readonly string[];
  names: Record<string, string>;
}

const optional = (label: string) => <>{label} <span className="font-normal text-muted-foreground">(optional)</span></>;

/** The settings of one step, and where each of its arrows goes. Everything here works by keyboard. */
export function StepForm({ graph, step, choices, problems, onChange, onRemove, onMakeFirst }: {
  graph: Graph; step: Step; choices: StepChoices; problems: Problem[]; onChange: (change: Partial<Step>) => void; onRemove: () => void; onMakeFirst: () => void;
}) {
  const c = step.config;
  const set = (change: Record<string, unknown>) => onChange({ config: { ...c, ...change } });
  const id = (k: string) => `step-${step.id}-${k}`;
  const others = graph.steps.filter((s) => s.id !== step.id);
  const fieldHint = choices.fields.length ? `Add details with ${choices.fields.slice(0, 3).map((f) => `{{${f}}}`).join(', ')}.` : 'Add details from the call with {{name}}.';
  const info = STEP_INFO[step.type];

  return (
    <Section
      title={<span className="flex items-center gap-2"><Icon name={info.icon} size={18} className="text-muted-foreground" /> {info.label}</span>}
      size="card"
      description={summary(step, choices.names)}
      actions={<Button size="sm" variant="ghost" aria-label="Remove this step" onClick={onRemove}><Icon name="delete" size={16} /> Remove</Button>}
    >
      {problems.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-md bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">
          {problems.map((p, i) => <li key={i}>{p.message}</li>)}
        </ul>
      )}
      <FormStack>
        {step.type === 'condition' && <ConditionFields step={step} choices={choices} set={set} id={id} />}

        {step.type === 'action' && (
          <>
            <Field id={id('type')} label="What to do">
              <Dropdown id={id('type')} value={String(c.type ?? '')} onChange={(v) => onChange({ config: { type: v } })} options={choices.actions.map((a) => ({ value: a, label: ACTIONS[a] ?? a }))} />
            </Field>
            {c.type === 'notify' && (
              <>
                <Field id={id('who')} label="Who">
                  <Dropdown
                    id={id('who')}
                    value={c.membershipId ? `m:${String(c.membershipId)}` : c.payloadField ? `f:${String(c.payloadField)}` : ''}
                    onChange={(v) => set(v.startsWith('m:') ? { membershipId: v.slice(2), payloadField: undefined } : { payloadField: v.slice(2), membershipId: undefined })}
                    options={[
                      { value: '', label: 'Choose…', disabled: true },
                      ...choices.fields.filter((f) => f.endsWith('Id') && f !== 'taskId' && f !== 'projectId' && f !== 'formId' && f !== 'requestId').map((f) => ({ value: `f:${f}`, label: `The ${fieldLabel(f).toLowerCase()}` })),
                      ...choices.people.map((p) => ({ value: `m:${p.value}`, label: p.label })),
                    ]}
                  />
                </Field>
                <Field id={id('message')} label="Message" hint={fieldHint}><Input id={id('message')} maxLength={300} value={String(c.message ?? '')} onChange={(e) => set({ message: e.target.value })} /></Field>
                <Field id={id('link')} label={optional('Link')} hint="A page in Company Brain, such as /work/my-tasks."><Input id={id('link')} value={String(c.link ?? '')} onChange={(e) => set({ link: e.target.value || undefined })} /></Field>
              </>
            )}
            {c.type === 'create_task' && (
              <>
                <Field id={id('project')} label="In project"><Dropdown id={id('project')} value={String(c.projectId ?? '')} onChange={(v) => set({ projectId: v })} options={[{ value: '', label: 'Choose…', disabled: true }, ...choices.projects]} /></Field>
                <Field id={id('title')} label="Task title" hint={fieldHint}><Input id={id('title')} maxLength={300} value={String(c.title ?? '')} onChange={(e) => set({ title: e.target.value })} /></Field>
                <Field id={id('due')} label={optional('Due after (days)')}><Input id={id('due')} type="number" min={0} max={365} value={c.dueInDays == null ? '' : String(c.dueInDays)} onChange={(e) => set({ dueInDays: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
                <p className="text-xs text-muted-foreground">The task is made by the person whose action started the workflow, and only in a project they can edit.</p>
              </>
            )}
            {c.type === 'webhook' && (
              <Field id={id('url')} label="Web address" hint="The event's details are sent to it as JSON."><Input id={id('url')} type="url" placeholder="https://" value={String(c.url ?? '')} onChange={(e) => set({ url: e.target.value })} /></Field>
            )}
            {c.type === 'send_chat_message' && (
              <>
                <FormRow>
                  <Field id={id('provider')} label="Where" className="flex-1"><Dropdown id={id('provider')} value={String(c.provider ?? '')} onChange={(v) => set({ provider: v })} options={[{ value: '', label: 'Choose…', disabled: true }, { value: 'slack', label: 'Slack' }, { value: 'teams', label: 'Microsoft Teams' }]} /></Field>
                  <Field id={id('channel')} label={optional('Channel')} className="flex-1"><Input id={id('channel')} value={String(c.channel ?? '')} onChange={(e) => set({ channel: e.target.value || undefined })} /></Field>
                </FormRow>
                <Field id={id('text')} label="Message" hint={fieldHint}><Textarea id={id('text')} maxLength={2000} value={String(c.text ?? '')} onChange={(e) => set({ text: e.target.value })} /></Field>
              </>
            )}
            {c.type === 'run_agent' && (
              <>
                <Field id={id('agent')} label="Agent" hint={choices.agents.length ? undefined : 'No agents yet. Make one under AI, Agents.'}><Dropdown id={id('agent')} value={String(c.agentId ?? '')} onChange={(v) => set({ agentId: v })} options={[{ value: '', label: 'Choose…', disabled: true }, ...choices.agents]} /></Field>
                <Field id={id('input')} label={optional('What to tell it')} hint={fieldHint}><Textarea id={id('input')} maxLength={2000} value={String(c.input ?? '')} onChange={(e) => set({ input: e.target.value || undefined })} /></Field>
              </>
            )}
          </>
        )}

        {step.type === 'approval' && (
          <>
            <Field id={id('approver')} label="Who approves"><Dropdown id={id('approver')} value={String(c.approverId ?? '')} onChange={(v) => set({ approverId: v })} options={[{ value: '', label: 'Choose…', disabled: true }, ...choices.people]} /></Field>
            <Field id={id('title')} label="What they are asked" hint={fieldHint}><Input id={id('title')} maxLength={200} value={String(c.title ?? '')} onChange={(e) => set({ title: e.target.value })} /></Field>
          </>
        )}

        {step.type === 'wait' && (
          <FormRow>
            <Field id={id('amount')} label="Wait for" className="w-32"><Input id={id('amount')} type="number" min={1} value={String(c.amount ?? '')} onChange={(e) => set({ amount: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
            <Field id={id('unit')} label="Unit" className="w-40"><Dropdown id={id('unit')} value={String(c.unit ?? 'days')} onChange={(v) => set({ unit: v })} options={[{ value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }]} /></Field>
          </FormRow>
        )}

        <div className="space-y-4 border-t border-border pt-4">
          {exitsOf(step.type).map((e) => (
            <Field key={e.key} id={id(`exit-${e.key}`)} label={e.label} hint={e.key === 'rejected' && !step.rejected ? 'If nothing is chosen, a rejection ends the run.' : undefined}>
              <Dropdown
                id={id(`exit-${e.key}`)}
                value={step[e.key] ?? ''}
                onChange={(v) => onChange({ [e.key]: v || null })}
                options={[{ value: '', label: 'End the run' }, ...others.map((s) => ({ value: s.id, label: `${STEP_INFO[s.type].label}: ${summary(s, choices.names)}` }))]}
              />
            </Field>
          ))}
          {graph.start !== step.id && <Button size="sm" variant="outline" onClick={onMakeFirst}>Make this the first step</Button>}
        </div>
      </FormStack>
    </Section>
  );
}

function ConditionFields({ step, choices, set, id }: { step: Step; choices: StepChoices; set: (c: Record<string, unknown>) => void; id: (k: string) => string }) {
  const conds = conditionsOf(step);
  const put = (list: Condition[]) => set({ conditions: list });
  const fieldOptions = choices.fields.map((f) => ({ value: f, label: fieldLabel(f) }));
  return (
    <>
      <Field id={id('label')} label={optional('Name')} hint="A short name for the check, shown on the canvas."><Input id={id('label')} maxLength={80} value={String(step.config.label ?? '')} onChange={(e) => set({ label: e.target.value || undefined })} /></Field>
      <Field id={id('match')} label="Go the yes way when">
        <Dropdown id={id('match')} value={step.config.match === 'any' ? 'any' : 'all'} onChange={(v) => set({ match: v })} options={[{ value: 'all', label: 'All of these are true' }, { value: 'any', label: 'Any of these is true' }]} />
      </Field>
      <ul className="space-y-3" aria-label="Checks">
        {conds.map((x, i) => (
          <li key={i} className="space-y-3 rounded-lg border border-border p-3">
            <FormRow>
              {fieldOptions.length ? (
                <Field id={id(`f${i}`)} label="Field" className="flex-1"><Dropdown id={id(`f${i}`)} value={x.field} onChange={(v) => put(conds.map((y, j) => (j === i ? { ...y, field: v } : y)))} options={[{ value: '', label: 'Choose…', disabled: true }, ...fieldOptions]} /></Field>
              ) : (
                <Field id={id(`f${i}`)} label="Field" className="flex-1"><Input id={id(`f${i}`)} value={x.field} onChange={(e) => put(conds.map((y, j) => (j === i ? { ...y, field: e.target.value } : y)))} /></Field>
              )}
              <Field id={id(`o${i}`)} label="Test" className="w-40"><Dropdown id={id(`o${i}`)} value={x.op} onChange={(v) => put(conds.map((y, j) => (j === i ? { ...y, op: v } : y)))} options={OPS} /></Field>
            </FormRow>
            <FormRow>
              <Field id={id(`v${i}`)} label="Value" className="flex-1"><Input id={id(`v${i}`)} value={x.value ?? ''} onChange={(e) => put(conds.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} /></Field>
              <Button type="button" size="sm" variant="ghost" aria-label={`Remove check ${i + 1}`} className="self-end" onClick={() => put(conds.filter((_, j) => j !== i))}><Icon name="close" size={16} /></Button>
            </FormRow>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => put([...conds, { field: '', op: 'eq', value: '' }])}><Icon name="add" size={16} /> Add a check</Button>
    </>
  );
}
