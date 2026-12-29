import { ProjectsPage } from '@/components/work/projects-page';
import { parseProjectsQuery } from '@/lib/projects-query';

export const metadata = { title: 'Projects' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ProjectsPage initial={parseProjectsQuery(await searchParams)} />;
}
