import { InvoicePage } from '@/components/business/procurement-records';

export const metadata = { title: 'Invoice' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <InvoicePage id={(await params).id} />;
}
