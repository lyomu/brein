import { ChangePasswordCard } from '@/components/account/change-password';
import { SecuritySettings } from '@/components/account/security-settings';
import { SignInMethodsCard } from '@/components/account/sign-in-methods';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Security" description="How you sign in to Company Brain." />
      <div className="space-y-4">
        <ChangePasswordCard />
        <SignInMethodsCard />
        <SecuritySettings />
      </div>
    </PageContainer>
  );
}
