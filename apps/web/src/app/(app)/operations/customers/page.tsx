import { CrmPage } from '@/components/business/crm-page';

export const metadata = { title: 'Customers' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <CrmPage tab={(await searchParams).tab} />;
}
