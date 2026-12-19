import { AgentsPage } from '@/components/agents/agents-page';

export const metadata = { title: 'Approvals' };

export default function Page() {
  return <AgentsPage initialTab="approvals" />;
}
