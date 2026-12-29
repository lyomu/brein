import { CustomerPage } from '@/components/business/customer-page';

export const metadata = { title: 'Customer' };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ document?: string }> }) {
  return <CustomerPage id={(await params).id} document={(await searchParams).document} />;
}
