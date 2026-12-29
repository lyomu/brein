import { Suspense } from 'react';

import { WorkQueuePage } from '@/components/work/work-queue';

export const metadata = { title: 'Reviews' };

export default function Page() {
  return (
    <Suspense>
      <WorkQueuePage view="reviews" />
    </Suspense>
  );
}
