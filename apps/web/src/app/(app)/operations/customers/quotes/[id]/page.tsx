import { QuotePage } from '@/components/business/quote-page';

export const metadata = { title: 'Quote' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <QuotePage id={(await params).id} />;
}
