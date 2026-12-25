'use client';

import { useState } from 'react';
import { Segmented } from '@company-brain/design-system';

import { BacklogView } from '@/components/planning/backlog-view';
import { GalleryView } from '@/components/planning/gallery-view';
import { TimelineView } from '@/components/planning/timeline-view';
import { ProjectTasks } from './project-tasks';

export type TasksView = 'list' | 'timeline' | 'backlog' | 'gallery';

const VIEWS: { value: TasksView; label: string }[] = [
  { value: 'list', label: 'List' },
  { value: 'timeline', label: 'Timeline' },
  { value: 'backlog', label: 'Backlog' },
  { value: 'gallery', label: 'Gallery' },
];

/** A project's Tasks tab: the task list, with the timeline, backlog and gallery as other ways to see the same tasks. */
export function ProjectTasksTab({ initial = 'list' }: { initial?: TasksView }) {
  const [view, setView] = useState<TasksView>(initial);

  function choose(v: TasksView) {
    setView(v);
    const sp = new URLSearchParams(window.location.search);
    if (v === 'list') sp.delete('view');
    else sp.set('view', v);
    const s = sp.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }

  return (
    <div className="space-y-4">
      <Segmented label="Tasks view" value={view} options={VIEWS} onChange={choose} className="w-fit" />
      {view === 'list' && <ProjectTasks />}
      {view === 'timeline' && <TimelineView />}
      {view === 'backlog' && <BacklogView />}
      {view === 'gallery' && <GalleryView />}
    </div>
  );
}
