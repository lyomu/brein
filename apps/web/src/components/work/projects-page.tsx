'use client';

import Link from 'next/link';
import { Button, EmptyState, Icon, Page } from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { useRealtimeEvent } from '@/lib/realtime';
import { listProjects } from '@/lib/work';
import { useData } from '@/lib/use-data';

/** Work → Projects: every project the person can see, and a way to start one. */
export function ProjectsPage() {
  const create = useCreate();
  const { data, error, reload } = useData('work-projects', () => listProjects(), []);
  useRealtimeEvent((e) => {
    if (e.type === 'work.project_changed') void reload();
  });

  return (
    <Page
      title="Projects"
      actions={
        <Button size="sm" onClick={create.project}>
          <Icon name="add" size={16} /> New project
        </Button>
      }
    >
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data && data.length === 0 && (
          <EmptyState icon="deployed_code" title="No projects yet" description="Start one to give your tasks a home." cta={{ label: 'New project', onClick: create.project }} />
        )}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data ?? []).map((p) => (
            <li key={p.id}>
              <Link
                href={`/work/projects/${p.id}`}
                className="block rounded-lg border border-border bg-card p-4 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center gap-2">
                  <Icon name="deployed_code" size={16} className="text-muted-foreground" />
                  <span className="truncate text-sm font-semibold text-foreground">{p.name}</span>
                  <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-xs text-body">{p.key}</span>
                </div>
                {p.description && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{p.description}</p>}
                {p.labels.length > 0 && (
                  <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-1">
                    {p.labels.map((l) => (
                      <li key={l} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-body">
                        {l}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  {p.doneCount} of {p.taskCount} tasks done · Owner {p.ownerName}
                </p>
              </Link>
            </li>
          ))}
        </ul>
    </Page>
  );
}
