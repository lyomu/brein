import { CrmInvoicePage } from '@/components/business/crm-invoices';

export const metadata = { title: 'Invoice' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CrmInvoicePage id={(await params).id} />;
}
