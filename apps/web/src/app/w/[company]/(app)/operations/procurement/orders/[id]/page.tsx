import { OrderPage } from '@/components/business/procurement-records';

export const metadata = { title: 'Purchase order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OrderPage id={(await params).id} />;
}
