'use client';

import { useRealtimeEvent } from './realtime';
import { useData } from './use-data';
import { projectStatuses, type StatusDef } from './work';

/** The statuses a project's tasks can have, kept fresh when an admin edits the workflow. */
export function useProjectStatuses(projectId: string): { statuses: StatusDef[]; reload: () => Promise<void> } {
  const { data, reload } = useData(`work-statuses-${projectId}`, () => projectStatuses(projectId), []);
  useRealtimeEvent((e) => {
    if (e.type === 'work.workflow_changed' || e.type === 'work.project_changed') void reload();
  });
  return { statuses: data ?? [], reload };
}
