import { OneOnOnePage } from '@/components/operations/people-one-on-ones';

export const metadata = { title: 'One-to-one' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OneOnOnePage id={(await params).id} />;
}
