import { PeopleOpsPage } from '@/components/operations/people-ops-page';

export const metadata = { title: 'People operations' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <PeopleOpsPage tab={(await searchParams).tab} />;
}
