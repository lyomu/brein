import { WorkspacePage } from '@/components/platform/workspace-page';

export const metadata = { title: 'Workspace' };

export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <WorkspacePage id={id} tab={tab?.[0] ?? ''} />;
}
