import { parseProjectsQuery, ProjectsPage } from '@/components/work/projects-page';

export const metadata = { title: 'Projects' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ProjectsPage initial={parseProjectsQuery(await searchParams)} />;
}
