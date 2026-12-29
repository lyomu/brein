import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { findCategory, findGuide, guidesIn, helpSlugs } from '@/help';
import { GuidePage, HelpCategoryPage } from '@/marketing/help/help-pages';

type Props = { params: Promise<{ slug: string }> };

/** /help/<area> and /help/<guide> share one address space; the content check keeps their slugs apart. */
export function generateStaticParams() {
  return helpSlugs().map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const g = findGuide(slug);
  if (g) return { title: `${g.title} · Help`, description: g.summary };
  const c = findCategory(slug);
  return c ? { title: `${c.title} · Help`, description: c.summary } : {};
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const guide = findGuide(slug);
  if (guide) {
    const category = findCategory(guide.category);
    if (!category) notFound();
    // Pictures are files in public/; a guide still reads correctly without one.
    const available = guide.steps
      .flatMap((s) => (s.picture ? [s.picture.id] : []))
      .filter((id) => existsSync(join(process.cwd(), 'public', 'help', 'en', `${id}.png`)));
    return <GuidePage guide={guide} category={category} available={available} />;
  }
  const category = findCategory(slug);
  if (!category) notFound();
  return <HelpCategoryPage category={category} guides={guidesIn(category.id)} />;
}
