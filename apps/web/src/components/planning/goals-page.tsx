'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Icon, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addKeyResult, createGoal, getGoal, listGoals, updateGoal, updateKeyResult, type GoalDetail, type GoalSummary } from '@/lib/planning';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const Bar = ({ value, label }: { value: number; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-24 rounded-full bg-muted">
    <div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} />
  </div>
);

function Tree({ goals, parent, depth, onOpen }: { goals: GoalSummary[]; parent: string | null; depth: number; onOpen: (id: string) => void }) {
  const kids = goals.filter((g) => g.parentId === parent);
  if (kids.length === 0) return null;
  return (
    <ul className={depth ? 'ml-4 border-l border-border pl-3' : ''}>
      {kids.map((g) => (
        <li key={g.id} className="py-1">
          <button type="button" onClick={() => onOpen(g.id)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-muted">
            <span className="text-xs text-muted-foreground capitalize">{g.level}</span>
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{g.title}</span>
            <span className="text-xs text-muted-foreground">{g.ownerName}</span>
            <Bar value={g.progress} label={`${g.title} progress`} />
            <span className="w-9 text-right text-xs text-foreground">{g.progress}%{g.overridden ? '*' : ''}</span>
          </button>
          <Tree goals={goals} parent={g.id} depth={depth + 1} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

/** Work → Goals: the company, department and team goal tree, with key results and calculated progress. */
export function GoalsPage() {
  const me = useMe();
  const goals = useData('goals', () => listGoals(), []);
  const [open, setOpen] = useState<string | null>(null);
  const detail = useData(open ? `goal-${open}` : null, () => getGoal(open!), null as GoalDetail | null);
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [kr, setKr] = useState('');
  const list = Array.isArray(goals.data) ? goals.data : [];
  const manage = can(me, 'org.manage');

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createGoal({ level: manage ? 'company' : 'team', title, parentId: open ?? undefined });
      setTitle('');
      setAdding(false);
      void goals.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  async function run(p: Promise<GoalDetail>) {
    try {
      await p;
      void detail.reload();
      void goals.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const d = detail.data;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Goals</h1>
        <span className="text-xs text-muted-foreground">* progress set by hand</span>
        {list.length > 0 && (
          <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            <Icon name="add" size={16} /> {open ? 'New sub-goal' : 'New goal'}
          </Button>
        )}
      </header>
      {list.length === 0 && !goals.error && (
        <EmptyState className="flex-1" icon="flag" title="No goals yet" description="Set a goal, then link key results to projects and tasks." cta={{ label: 'Add your first goal', onClick: () => setAdding(true) }} />
      )}
      <div className={list.length === 0 && !goals.error ? 'hidden' : 'grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2'}>
        <section aria-label="Goal tree">
          {goals.error && <p role="alert" className="text-sm text-destructive">{goals.error}</p>}
          <Tree goals={list} parent={null} depth={0} onOpen={setOpen} />
        </section>
        <section aria-label="Goal detail">
          {!d && <p className="text-xs text-muted-foreground">Choose a goal to see its key results.</p>}
          {d && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">{d.goal.title}</h2>
              <p className="text-xs text-muted-foreground">Owner {d.goal.ownerName}. Progress {d.goal.progress}%.</p>
              {d.canEdit && (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => void run(updateGoal(d.goal.id, { manualProgress: Math.min(100, d.goal.progress + 10) }))}>Set by hand (+10)</Button>
                  {d.goal.overridden && <Button variant="ghost" size="sm" onClick={() => void run(updateGoal(d.goal.id, { clearManual: true }))}>Calculate again</Button>}
                </div>
              )}
              <ul className="space-y-2">
                {d.keyResults.map((k) => (
                  <li key={k.id} className="rounded-md border border-border p-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-sm text-foreground">{k.title}</span>
                      <Bar value={k.progress} label={`${k.title} progress`} />
                      <span className="text-xs">{k.progress}%{k.overridden ? '*' : ''}</span>
                    </div>
                    <ul className="mt-1 text-xs text-muted-foreground">
                      {k.links.map((l) => (
                        <li key={`${l.type}-${l.id}`}><Icon name="link" size={12} /> {l.visible ? l.label : 'Private work'} ({l.progress}%)</li>
                      ))}
                    </ul>
                    {d.canEdit && k.overridden && <Button variant="link" size="sm" onClick={() => void run(updateKeyResult(k.id, { clearManual: true }))}>Calculate again</Button>}
                  </li>
                ))}
              </ul>
              {d.canEdit && (
                <form onSubmit={(e) => { e.preventDefault(); void run(addKeyResult(d.goal.id, kr)); setKr(''); }} className="flex items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="kr-title">New key result</Label>
                    <Input id="kr-title" value={kr} maxLength={200} onChange={(e) => setKr(e.target.value)} />
                  </div>
                  <Button type="submit" size="sm" disabled={!kr.trim()}>Add</Button>
                </form>
              )}
            </div>
          )}
        </section>
      </div>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent size="sm">
          <form onSubmit={add}>
            <DialogHeader>
              <DialogTitle>{open ? 'New sub-goal' : 'New goal'}</DialogTitle>
              <DialogDescription>{open ? 'It sits under the goal you have open.' : 'Name what you want to achieve. You can add key results next.'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1 py-4">
              <Label htmlFor="goal-title">Goal</Label>
              <Input id="goal-title" value={title} maxLength={200} autoFocus onChange={(e) => setTitle(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              <Button type="submit" disabled={!title.trim()}>Add goal</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
