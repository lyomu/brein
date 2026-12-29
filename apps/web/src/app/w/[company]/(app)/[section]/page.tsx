import { notFound, redirect } from 'next/navigation';

import { navItems, sectionLanding } from '@/components/shell/nav';

/**
 * A section without a landing page of its own (such as /work or /people)
 * sends people to its first real screen. Sections with their own page.tsx
 * (calendar, mail, ai) never reach this route.
 */

const sections = navItems.filter((i) => i.href !== '/');

type Props = { params: Promise<{ company: string; section: string }> };

export default async function SectionPage({ params }: Props) {
  const { company, section } = await params;
  const item = sections.find((i) => i.href === `/${section}`);
  if (!item) notFound();
  redirect(`/w/${company}${sectionLanding(item)}`);
}
