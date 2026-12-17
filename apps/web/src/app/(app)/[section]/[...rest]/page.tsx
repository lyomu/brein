import { notFound } from 'next/navigation';
import { EmptyState } from '@company-brain/design-system';

import { navItems, subRoutes } from '@/components/shell/nav';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { TaskList } from '@/components/work/task-list';

/** Sub-pages from the contextual panel. Placeholders, except the sample task list. */

const routes = subRoutes();

export function generateStaticParams() {
  return routes.map((r) => ({ section: r.section, rest: r.rest }));
}

export const dynamicParams = false;

type Props = { params: Promise<{ section: string; rest: string[] }> };

function find(section: string, rest: string[]) {
  const path = [section, ...rest].join('/');
  return routes.find((r) => [r.section, ...r.rest].join('/') === path);
}

export async function generateMetadata({ params }: Props) {
  const { section, rest } = await params;
  return { title: find(section, rest)?.label };
}

export default async function SubPage({ params }: Props) {
  const { section, rest } = await params;
  const route = find(section, rest);
  if (!route) notFound();

  if (section === 'work' && rest.join('/') === 'tasks') return <TaskList />;

  const parent = navItems.find((i) => i.href === `/${section}`);
  return (
    <PageContainer>
      <PageHeader title={route.label} description={parent ? `${parent.label} · placeholder page` : undefined} />
      <EmptyState icon={parent?.icon ?? 'construction'} title={`${route.label} is coming`} description="This page is a placeholder in the app shell." />
    </PageContainer>
  );
}
