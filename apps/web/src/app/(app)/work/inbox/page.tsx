import { Suspense } from 'react';

import { WorkQueuePage } from '@/components/work/work-queue';

export const metadata = { title: 'Inbox' };

export default function Page() {
  return (
    <Suspense>
      <WorkQueuePage view="inbox" />
    </Suspense>
  );
}
