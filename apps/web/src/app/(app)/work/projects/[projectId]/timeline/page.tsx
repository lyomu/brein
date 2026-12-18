import { TimelinePage } from '@/components/planning/timeline-page';

export const metadata = { title: 'Timeline' };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <TimelinePage projectId={projectId} />;
}
