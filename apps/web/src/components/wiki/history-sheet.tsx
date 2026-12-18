'use client';

import { useEffect, useState } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import {
  Button,
  EmptyState,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  cn,
  toast,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap, type WikiVersion, type WikiVersionSummary } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { wikiExtensions } from '@/lib/wiki/extensions';

/**
 * Earlier versions of the page, saved automatically as people edit (at most every ten minutes)
 * or by hand. Restoring replaces the content as a normal edit, so it can be undone.
 */
export function HistorySheet({
  open,
  onClose,
  pageId,
  canEdit,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  pageId: string;
  canEdit: boolean;
  onRestore: (content: JSONContent) => void;
}) {
  const [versions, setVersions] = useState<WikiVersionSummary[] | null>(null);
  const [selected, setSelected] = useState<WikiVersion | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (PREVIEW) return setVersions([]);
    try {
      setVersions(await unwrap(client.GET('/api/v1/wiki/pages/{id}/versions', { params: { path: { id: pageId } } })));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  useEffect(() => {
    if (open) {
      setSelected(null);
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pageId]);

  async function pick(id: string) {
    try {
      setSelected(await unwrap(client.GET('/api/v1/wiki/pages/{id}/versions/{versionId}', { params: { path: { id: pageId, versionId: id } } })));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function saveNow() {
    try {
      await unwrap(client.POST('/api/v1/wiki/pages/{id}/versions', { params: { path: { id: pageId } } }));
      toast.success('Version saved.');
      void load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Version history</SheetTitle>
          <SheetDescription>Saved automatically while people edit, at most every ten minutes.</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-3">
          {canEdit && (
            <Button variant="secondary" size="sm" onClick={() => void saveNow()}>
              Save a version now
            </Button>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {versions?.length === 0 && (
            <EmptyState icon="history" title="No versions yet" description="A version is saved once the page has some writing." />
          )}
          <ul aria-label="Versions" className="space-y-1">
            {versions?.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  aria-current={selected?.id === v.id}
                  onClick={() => void pick(v.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-secondary',
                    selected?.id === v.id && 'bg-secondary',
                  )}
                >
                  <span className="text-foreground">
                    {new Date(v.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{v.createdBy}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected && (
            <section aria-label="Selected version" className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-foreground">{selected.title || 'Untitled'}</p>
                {canEdit && (
                  <Button size="sm" onClick={() => onRestore(JSON.parse(selected.content) as JSONContent)}>
                    Restore this version
                  </Button>
                )}
              </div>
              <VersionPreview content={JSON.parse(selected.content) as JSONContent} />
            </section>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function VersionPreview({ content }: { content: JSONContent }) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: false,
      extensions: wikiExtensions({ editable: false }),
      content,
      editorProps: { attributes: { class: 'wiki-content', 'aria-label': 'Version content' } },
    },
    [content],
  );
  return <EditorContent editor={editor} />;
}
