import { OpportunityPage } from '@/components/business/crm-records';

export const metadata = { title: 'Opportunity' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OpportunityPage id={(await params).id} />;
}
