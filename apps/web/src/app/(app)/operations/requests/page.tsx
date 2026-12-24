import { RequestsPage } from '@/components/operations/requests-page';

export const metadata = { title: 'Requests' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <RequestsPage tab={(await searchParams).tab} />;
}
