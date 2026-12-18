'use client';

import Link from 'next/link';
import { Icon } from '@company-brain/design-system';

import { useData } from '@/lib/use-data';
import { projectsOfPage } from '@/lib/work';

/** The projects this page is attached to (only ones you can open). Renders nothing when there are none. */
export function PageProjects({ pageId }: { pageId: string }) {
  const projects = useData(`page-projects-${pageId}`, () => projectsOfPage(pageId), []);
  const list = Array.isArray(projects.data) ? projects.data : [];
  if (list.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>Used in</span>
      {list.map((p) => (
        <Link key={p.projectId} href={`/work/projects/${p.projectId}`} className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-foreground hover:bg-secondary">
          <Icon name="folder_open" size={14} /> {p.name}
        </Link>
      ))}
    </p>
  );
}
