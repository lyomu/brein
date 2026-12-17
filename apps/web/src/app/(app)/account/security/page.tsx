import { ChangePasswordCard } from '@/components/account/change-password';
import { SecuritySettings } from '@/components/account/security-settings';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Security" description="How you sign in to Company Brain." />
      <div className="space-y-4">
        <ChangePasswordCard />
        <SecuritySettings />
      </div>
    </PageContainer>
  );
}
