'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Icon, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  addToPortfolio,
  createPortfolio,
  deletePortfolio,
  getPortfolio,
  HEALTH_LABEL,
  listPortfolios,
  removeFromPortfolio,
  type PortfolioDetail,
} from '@/lib/portfolios';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';

/** Work → Portfolios: groups of projects with a rolled-up view of tasks, risks and reported health. */
export function PortfoliosPage() {
  const list = useData('portfolios', () => listPortfolios(), []);
  const projects = useData('work-projects', () => listProjects(), []);
  const [open, setOpen] = useState<string | null>(null);
  const detail = useData(open ? `portfolio-${open}` : null, () => getPortfolio(open!), null as PortfolioDetail | null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState('');
  const rows = Array.isArray(list.data) ? list.data : [];
  const all = Array.isArray(projects.data) ? projects.data : [];
  const d = detail.data && 'portfolio' in detail.data ? detail.data : null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createPortfolio(name);
      setName('');
      setAdding(false);
      void list.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  async function run(p: Promise<unknown>) {
    try {
      await p;
      void detail.reload();
      void list.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Portfolios</h1>
        {rows.length > 0 && (
          <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            <Icon name="add" size={16} /> New portfolio
          </Button>
        )}
      </div>
      {rows.length === 0 && !list.error && (
        <EmptyState className="flex-1" icon="folder" title="No portfolios yet" description="Group projects to see their tasks, risks and health together." cta={{ label: 'Create your first portfolio', onClick: () => setAdding(true) }} />
      )}
      <div className={rows.length === 0 && !list.error ? 'hidden' : 'grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[18rem_1fr]'}>
        <div className="space-y-3">
          <ul className="space-y-1">
            {rows.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(p.id)} aria-current={open === p.id} className="w-full rounded border border-border px-2 py-1.5 text-left hover:bg-muted">
                  <span className="block truncate text-xs text-foreground">{p.name}</span>
                  <span className="text-xs text-muted-foreground">{p.visibleProjects} projects · {p.doneTasks} of {p.doneTasks + p.openTasks} tasks done</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          {!d && <p className="text-xs text-muted-foreground">Choose a portfolio to see its projects.</p>}
          {d && (
            <section aria-label={d.portfolio.name} className="space-y-3">
              <h2 className="text-sm text-foreground">{d.portfolio.name}</h2>
              <p className="text-xs text-muted-foreground">
                Owner {d.portfolio.ownerName}. {d.portfolio.hiddenProjects > 0 && `${d.portfolio.hiddenProjects} more you can't open are not counted.`}
              </p>
              <ul className="divide-y divide-border rounded border border-border">
                {d.projects.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">{p.key}</span>
                    <a href={`/work/projects/${p.id}`} className="min-w-0 flex-1 truncate text-foreground hover:underline">{p.name}</a>
                    <span className="text-muted-foreground">{p.doneCount}/{p.taskCount} tasks</span>
                    <span className="text-muted-foreground">{p.openRisks} open risks</span>
                    <span className="w-16 text-right text-foreground">{p.health ? HEALTH_LABEL[p.health] : 'No report'}</span>
                    {d.canEdit && (
                      <Button size="sm" variant="ghost" aria-label={`Remove ${p.name} from portfolio`} onClick={() => void run(removeFromPortfolio(d.portfolio.id, p.id))}>Remove</Button>
                    )}
                  </li>
                ))}
                {d.projects.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No projects in this portfolio yet.</li>}
              </ul>
              {d.canEdit && (
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Label htmlFor="pf-project">Add a project</Label>
                    <select id="pf-project" className={field} value={pick} onChange={(e) => setPick(e.target.value)}>
                      <option value="">Choose a project</option>
                      {all.filter((p) => !d.projects.some((x) => x.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
                    </select>
                  </div>
                  <Button size="sm" disabled={!pick} onClick={() => { void run(addToPortfolio(d.portfolio.id, pick)); setPick(''); }}>Add</Button>
                  <Button size="sm" variant="danger" onClick={() => { void run(deletePortfolio(d.portfolio.id)); setOpen(null); }}>Delete portfolio</Button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent size="sm">
          <form onSubmit={add}>
            <DialogHeader>
              <DialogTitle>New portfolio</DialogTitle>
              <DialogDescription>A portfolio groups projects. You can add them once it exists.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1 py-4">
              <Label htmlFor="pf-name">Portfolio name</Label>
              <Input id="pf-name" required maxLength={120} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              <Button type="submit" disabled={!name.trim()}>Create portfolio</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
