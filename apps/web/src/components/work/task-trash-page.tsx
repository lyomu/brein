'use client';

import { useState } from 'react';
import { Button, EmptyState, Icon, toast } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import Link, { useRouter } from '@/lib/nav';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { listTrash, restoreTask, taskHref, type TrashedTask } from '@/lib/work';

/**
 * Deleted tasks from the projects you can open. Each one is removed for good after 30 days,
 * with its sub-tasks, comments and files. Editors of the project can restore it.
 */
export function TaskTrashPage() {
  const trash = useData<TrashedTask[]>('work-trash', listTrash, []);
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();

  useRealtimeEvent((e) => {
    if (e.type.startsWith('work.task')) void trash.reload();
  });

  async function restore(t: TrashedTask) {
    setBusy(t.id);
    try {
      await restoreTask(t.id);
      toast.success(`${t.key} restored.`, { action: { label: 'Open', onClick: () => router.push(taskHref(t.key)) } });
      await trash.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <PageContainer>
      <PageHeader title="Trash" description="Deleted tasks from projects you can open. Each is removed for good 30 days after it was deleted." />
      {trash.error ? (
        <EmptyState icon="delete" title="The trash can't be shown" description={trash.error} />
      ) : trash.data === null ? (
        <p role="status" className="text-sm text-muted-foreground">Loading…</p>
      ) : trash.data.length === 0 ? (
        <EmptyState icon="delete" title="The trash is empty" description="Tasks you delete stay here for 30 days, so you can restore them." />
      ) : (
        <ul aria-label="Deleted tasks" className="space-y-1">
          {trash.data.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 text-sm">
              <Icon name="delete" size={16} className="text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-body">
                  <span className="font-mono text-xs text-muted-foreground">{t.key}</span> {t.title}
                  {t.subtasks > 0 && <span className="text-muted-foreground"> · {t.subtasks === 1 ? '1 sub-task' : `${t.subtasks} sub-tasks`}</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  <Link href={`/work/projects/${t.projectId}`} className="hover:underline">{t.projectName}</Link>
                  {' · '}Deleted {shortDate(t.deletedAt)}{t.deletedByName ? ` by ${t.deletedByName}` : ''}
                  {' · '}Removed for good {shortDate(t.removedOn)}
                </p>
              </div>
              {t.canRestore && (
                <Button variant="ghost" size="sm" loading={busy === t.id} onClick={() => void restore(t)} aria-label={`Restore ${t.key}`}>
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
