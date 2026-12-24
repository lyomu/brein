'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Icon, List, ListRow, Section, toast } from '@company-brain/design-system';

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
    <Section
      title="Documents"
      aria-label="Documents"
      actions={editable && <Button variant="secondary" size="sm" onClick={() => setPicking(true)}><Icon name="add" size={16} /> Attach a page</Button>}
    >
      {list.length === 0 && <p className="text-sm text-muted-foreground">No wiki pages attached yet.</p>}
      {list.length > 0 && (
        <List>
          {list.map((d) => (
            <ListRow
              key={d.pageId}
              leading={<Icon name="description" size={16} className="text-muted-foreground" />}
              title={<Link href={`/knowledge/wiki/${d.pageId}`} className="hover:underline">{d.title || 'Untitled'}</Link>}
              actions={editable && (
                <Button variant="ghost" size="icon-sm" aria-label={`Detach ${d.title || 'Untitled'}`} onClick={() => void act(() => detachDocument(project.id, d.pageId))}>
                  <Icon name="close" size={16} />
                </Button>
              )}
            />
          ))}
        </List>
      )}
      <PagePicker
        open={picking}
        onOpenChange={setPicking}
        title="Attach a wiki page"
        exclude={new Set(list.map((d) => d.pageId))}
        onPick={(page) => {
          if (page) void act(() => attachDocument(project.id, page.id));
        }}
      />
    </Section>
  );
}
