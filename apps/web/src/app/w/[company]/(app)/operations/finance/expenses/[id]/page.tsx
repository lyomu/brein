import { ExpensePage } from '@/components/operations/finance-detail';

export const metadata = { title: 'Expense' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ExpensePage id={(await params).id} />;
}
