import { CrmPage } from '@/components/business/crm-page';

export const metadata = { title: 'CRM' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; lead?: string }> }) {
  const { tab, lead } = await searchParams;
  return <CrmPage tab={tab} lead={lead} />;
}
