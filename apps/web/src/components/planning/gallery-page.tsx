'use client';

import { EmptyState } from '@company-brain/design-system';

import { getTimeline } from '@/lib/planning';
import { useData } from '@/lib/use-data';

/** A project's tasks as cards (gallery view). */
export function GalleryPage({ projectId }: { projectId: string }) {
  const tl = useData(`gallery-${projectId}`, () => getTimeline(projectId), { tasks: [], edges: [], criticalDays: 0 });
  const tasks = tl.data && Array.isArray(tl.data.tasks) ? tl.data.tasks.filter((t) => !t.parentId) : [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Gallery</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tl.error && <p role="alert" className="text-sm text-destructive">{tl.error}</p>}
        {tasks.length === 0 && !tl.error && <EmptyState icon="grid_view" title="No tasks" description="Tasks appear here as cards." />}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tasks.map((t) => (
            <li key={t.id} aria-label={t.title} className="rounded-md border border-border bg-card p-3">
              <p className="text-xs text-muted-foreground">{t.key}</p>
              <h2 className="text-sm font-medium text-foreground">{t.title}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{t.assigneeName ?? 'Unassigned'}{t.dueDate ? `, due ${t.dueDate}` : ''}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
