import { FinancePage } from '@/components/operations/finance-page';

export const metadata = { title: 'Finance' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <FinancePage tab={(await searchParams).tab} />;
}
