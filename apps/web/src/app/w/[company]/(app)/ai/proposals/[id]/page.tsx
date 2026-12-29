import { ProposalPage } from '@/components/ai/proposal-page';

export const metadata = { title: 'AI proposal' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProposalPage id={id} />;
}
