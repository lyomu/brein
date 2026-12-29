import { ProjectTasksTab, type TasksView } from '@/components/work/project-tasks-tab';

export const metadata = { title: 'Project tasks' };

const VIEWS: TasksView[] = ['list', 'timeline', 'backlog', 'gallery'];

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  return <ProjectTasksTab initial={VIEWS.includes(view as TasksView) ? (view as TasksView) : 'list'} />;
}
