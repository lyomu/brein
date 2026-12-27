import { Suspense } from 'react';

import { WorkQueuePage } from '@/components/work/work-queue';

export const metadata = { title: 'Drafts' };

export default function Page() {
  return (
    <Suspense>
      <WorkQueuePage view="drafts" />
    </Suspense>
  );
}
