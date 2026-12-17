import { ProfileSettings } from '@/components/account/profile-settings';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Profile' };

export default function ProfilePage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Profile" description="How people see you in Company Brain." />
      <ProfileSettings />
    </PageContainer>
  );
}
