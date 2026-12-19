'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { createRule, decideApproval, listApprovals, listRules, listRuns, setRuleEnabled } from '@/lib/operations';
import { useData } from '@/lib/use-data';

const TRIGGERS = [
  ['task.created', 'A task is created'],
  ['task.status_changed', 'A task changes status'],
  ['request.created', 'A service request is sent'],
  ['webhook.received', 'An outside system calls the workflow'],
] as const;

/** Operations → Workflows: rules (trigger, optional condition, one action), their run history and the approvals waiting for you. */
export function WorkflowsPage() {
  const rules = useData('rules', () => listRules(), []);
  const runs = useData('runs', () => listRuns(), []);
  const approvals = useData('approvals', () => listApprovals(), []);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<string>(TRIGGERS[0][0]);
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const rs = Array.isArray(rules.data) ? rules.data : [];
  const rn = Array.isArray(runs.data) ? runs.data : [];
  const ap = (Array.isArray(approvals.data) ? approvals.data : []).filter((a) => a.status === 'pending');

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createRule({
        name,
        trigger,
        conditions: field ? [{ field, op: 'eq', value }] : [],
        actions: [{ type: 'notify', payloadField: 'requesterId', message: message || 'A workflow ran' }],
      });
      setName('');
      void rules.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  const decide = async (id: string, approve: boolean) => {
    try {
      await decideApproval(id, approve);
      void approvals.reload();
      void runs.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Workflows</h1></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {(rules.error || approvals.error) && <p role="alert" className="text-sm text-destructive">{rules.error ?? approvals.error}</p>}
        {ap.length > 0 && (
          <section aria-label="Waiting for you">
            <h2 className="text-xs font-semibold text-foreground">Waiting for your approval</h2>
            <ul className="space-y-1">
              {ap.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-xs">
                  <span className="flex-1 text-foreground">{a.title} <span className="text-muted-foreground">({a.ruleName})</span></span>
                  <Button size="sm" onClick={() => void decide(a.id, true)}>Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => void decide(a.id, false)}>Reject</Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-label="Rules">
          <h2 className="text-xs font-semibold text-foreground">Rules</h2>
          {rs.length === 0 && !rules.error && <EmptyState icon="account_tree" title="No workflows yet" description="Add a rule below. Only people who manage the organisation can see this list." />}
          <ul className="divide-y divide-border text-xs">
            {rs.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-1">
                <span className="flex-1 text-foreground">{r.name} <span className="text-muted-foreground">when {r.trigger}</span></span>
                <Button size="sm" variant="ghost" onClick={() => void setRuleEnabled(r.id, !r.enabled).then(() => rules.reload()).catch((e) => toast(errorMessage(e)))}>{r.enabled ? 'Turn off' : 'Turn on'}</Button>
              </li>
            ))}
          </ul>
          <form onSubmit={add} className="mt-2 grid max-w-xl gap-2">
            <div className="space-y-1"><Label htmlFor="rule-name">Name</Label><Input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1">
              <Label htmlFor="rule-trigger">When</Label>
              <select id="rule-trigger" className="w-full rounded border border-border bg-background px-2 py-1 text-xs" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
                {TRIGGERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 space-y-1"><Label htmlFor="rule-field">Only if this field</Label><Input id="rule-field" value={field} placeholder="for example statusKind" onChange={(e) => setField(e.target.value)} /></div>
              <div className="flex-1 space-y-1"><Label htmlFor="rule-value">equals</Label><Input id="rule-value" value={value} onChange={(e) => setValue(e.target.value)} /></div>
            </div>
            <div className="space-y-1"><Label htmlFor="rule-msg">Then tell the requester</Label><Input id="rule-msg" value={message} onChange={(e) => setMessage(e.target.value)} /></div>
            <Button type="submit" size="sm" disabled={!name.trim()}>Add workflow</Button>
          </form>
        </section>
        <section aria-label="Run history">
          <h2 className="text-xs font-semibold text-foreground">Recent runs</h2>
          <ul className="text-xs text-muted-foreground">
            {rn.slice(0, 20).map((r) => <li key={r.id}>{r.ruleName}: {r.status}. {r.log.join(' ')}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
