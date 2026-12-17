import { NotificationPreferences } from '@/components/account/notification-preferences';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Preferences' };

export default function PreferencesPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Preferences" description="Choose what Company Brain tells you about, and how." />
      <NotificationPreferences />
    </PageContainer>
  );
}
