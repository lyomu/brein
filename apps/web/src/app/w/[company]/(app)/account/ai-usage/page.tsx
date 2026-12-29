import { MyAiUsageCard } from '@/components/ai-usage/ai-limits';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Your AI usage' };

export default function Page() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Your AI usage" description="What your AI use cost this month, and your limit if one applies." />
      <MyAiUsageCard />
    </PageContainer>
  );
}
