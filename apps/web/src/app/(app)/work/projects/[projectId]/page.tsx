import { Suspense } from 'react';

import { ProjectPage } from '@/components/work/project-page';

export const metadata = { title: 'Project' };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <Suspense>
      <ProjectPage projectId={projectId} />
    </Suspense>
  );
}
