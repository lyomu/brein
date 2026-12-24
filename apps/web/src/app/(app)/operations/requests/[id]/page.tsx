import { RequestPage } from '@/components/operations/request-page';

export const metadata = { title: 'Request' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <RequestPage id={(await params).id} />;
}
