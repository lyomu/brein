import { WorkQueuePage } from '@/components/work/work-queue';

export const metadata = { title: 'Inbox' };

export default function Page() {
  return <WorkQueuePage view="inbox" />;
}
