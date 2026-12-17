import { SecuritySettings } from '@/components/account/security-settings';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Security" description="How you sign in to Company Brain." />
      <SecuritySettings />
    </PageContainer>
  );
}
