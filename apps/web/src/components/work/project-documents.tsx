'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Icon, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { useData } from '@/lib/use-data';
import { attachDocument, canEdit, detachDocument, listDocuments, type Project } from '@/lib/work';
import { PagePicker } from '@/components/wiki/page-picker';

/** Wiki pages attached to a project. Only the pages you can open are listed. */
export function ProjectDocuments({ project }: { project: Project }) {
  const docs = useData(`work-docs-${project.id}`, () => listDocuments(project.id), []);
  const [picking, setPicking] = useState(false);
  const editable = canEdit(project.access) && !project.archived;
  const list = Array.isArray(docs.data) ? docs.data : [];

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      void docs.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  if (list.length === 0 && !editable) return null;
  return (
    <section aria-label="Documents" className="shrink-0 border-b border-border px-4 py-2">
      <div className="flex items-center gap-2">
        <h2 className="text-xs font-semibold text-foreground">Documents</h2>
        {editable && (
          <Button variant="ghost" size="sm" onClick={() => setPicking(true)}>
            <Icon name="add" size={16} /> Attach a page
          </Button>
        )}
      </div>
      {list.length === 0 && <p className="text-xs text-muted-foreground">No wiki pages attached yet.</p>}
      <ul className="mt-1 flex flex-wrap gap-2">
        {list.map((d) => (
          <li key={d.pageId} className="flex items-center gap-1 rounded-md border border-border bg-card py-1 pl-2 pr-1 text-xs">
            <Icon name="description" size={16} className="text-muted-foreground" />
            <Link href={`/knowledge/wiki/${d.pageId}`} className="max-w-56 truncate font-medium text-foreground hover:underline">
              {d.title || 'Untitled'}
            </Link>
            {editable && (
              <Button variant="ghost" size="icon-sm" aria-label={`Detach ${d.title || 'Untitled'}`} onClick={() => void act(() => detachDocument(project.id, d.pageId))}>
                <Icon name="close" size={14} />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <PagePicker
        open={picking}
        onOpenChange={setPicking}
        title="Attach a wiki page"
        exclude={new Set(list.map((d) => d.pageId))}
        onPick={(page) => {
          if (page) void act(() => attachDocument(project.id, page.id));
        }}
      />
    </section>
  );
}
