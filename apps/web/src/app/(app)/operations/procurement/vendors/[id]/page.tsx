import { VendorPage } from '@/components/business/procurement-records';

export const metadata = { title: 'Vendor' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <VendorPage id={(await params).id} />;
}
