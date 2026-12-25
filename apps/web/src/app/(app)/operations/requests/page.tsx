import { RequestsPage, type RequestsQuery } from '@/components/operations/requests-page';

export const metadata = { title: 'Requests' };

export default async function Page({ searchParams }: { searchParams: Promise<RequestsQuery> }) {
  const { tab, view, q, formId, priority, assigneeId } = await searchParams;
  return <RequestsPage query={{ tab, view, q, formId, priority, assigneeId }} />;
}
