import { notFound } from 'next/navigation';
import { EmptyState } from '@company-brain/design-system';

import { navItems } from '@/components/shell/nav';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

/** Placeholder page for each top-level section until its module is built. */

const sections = navItems.filter((i) => i.href !== '/');

export function generateStaticParams() {
  return sections.map((i) => ({ section: i.href.slice(1) }));
}

export const dynamicParams = false;

type Props = { params: Promise<{ section: string }> };

export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return { title: sections.find((i) => i.href === `/${section}`)?.label };
}

export default async function SectionPage({ params }: Props) {
  const { section } = await params;
  const item = sections.find((i) => i.href === `/${section}`);
  if (!item) notFound();

  return (
    <PageContainer>
      <PageHeader title={item.label} description={item.description} />
      <EmptyState icon={item.icon} title={`${item.label} is coming`} description="This section is a placeholder in the app shell." />
    </PageContainer>
  );
}
