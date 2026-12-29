import { PageView } from '@/components/wiki/page-view';

export const metadata = { title: 'Wiki' };

export default async function Page({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  return <PageView pageId={pageId} />;
}
