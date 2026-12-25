import { redirect } from 'next/navigation';

const SECTIONS: Record<string, string> = { leave: 'leave', reviews: 'reviews', 'one-to-ones': 'one-on-ones', 'one-on-ones': 'one-on-ones', onboarding: 'onboarding' };

/** People operations has a page per section; old links with ?tab= land on the right one. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect(`/operations/people/${SECTIONS[tab ?? ''] ?? 'leave'}`);
}
