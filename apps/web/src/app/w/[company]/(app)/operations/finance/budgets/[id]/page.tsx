import { BudgetPage } from '@/components/operations/finance-detail';

export const metadata = { title: 'Budget' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <BudgetPage id={(await params).id} />;
}
