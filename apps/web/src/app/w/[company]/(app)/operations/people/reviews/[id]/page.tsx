import { ReviewPage } from '@/components/operations/people-reviews';

export const metadata = { title: 'Review' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ReviewPage id={(await params).id} />;
}
