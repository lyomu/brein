import { LeavePage } from '@/components/operations/people-leave';

export const metadata = { title: 'Leave' };

export default async function Page({ searchParams }: { searchParams: Promise<{ ask?: string }> }) {
  return <LeavePage ask={(await searchParams).ask === '1'} />;
}
