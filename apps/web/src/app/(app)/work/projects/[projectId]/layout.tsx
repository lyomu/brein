import { Suspense } from 'react';

import { ProjectShell } from '@/components/work/project-shell';

export default async function Layout({ params, children }: { params: Promise<{ projectId: string }>; children: React.ReactNode }) {
  const { projectId } = await params;
  return (
    <Suspense>
      <ProjectShell projectId={projectId}>{children}</ProjectShell>
    </Suspense>
  );
}
