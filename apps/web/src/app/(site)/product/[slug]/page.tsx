import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { modules } from '@/marketing/content';
import { ModulePage } from '@/marketing/pages';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return modules.map((m) => ({ slug: m.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = modules.find((x) => x.slug === (await params).slug);
  return m ? { title: m.name, description: m.intro } : {};
}

export default async function Page({ params }: Props) {
  const m = modules.find((x) => x.slug === (await params).slug);
  if (!m) notFound();
  return <ModulePage module={m} />;
}
