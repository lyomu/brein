import { PeopleOpsPage } from '@/components/operations/people-ops-page';

export const metadata = { title: 'People operations' };

type Props = { searchParams: Promise<{ tab?: string }> };

/** `?tab=leave` opens the Leave tab; the People menu links there. */
export default async function Page({ searchParams }: Props) {
  const { tab } = await searchParams;
  return <PeopleOpsPage tab={tab} />;
}
