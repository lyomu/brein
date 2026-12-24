import { ProcurementPage } from '@/components/business/procurement-page';

export const metadata = { title: 'Procurement' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <ProcurementPage tab={(await searchParams).tab} />;
}
