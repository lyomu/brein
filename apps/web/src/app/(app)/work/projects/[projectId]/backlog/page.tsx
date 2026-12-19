import { BacklogPage } from '@/components/planning/backlog-page';

export const metadata = { title: 'Backlog' };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <BacklogPage projectId={projectId} />;
}
