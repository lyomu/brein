import { LeadPage } from '@/components/business/crm-records';

export const metadata = { title: 'Lead' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <LeadPage id={(await params).id} />;
}
