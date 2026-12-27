import { AppearancePreferences } from '@/components/account/appearance-preferences';
import { NotificationPreferences } from '@/components/account/notification-preferences';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Preferences' };

export default function PreferencesPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader title="Preferences" description="How Company Brain looks for you, and what it tells you about." />
      <div className="space-y-6">
        <AppearancePreferences />
        <NotificationPreferences />
      </div>
    </PageContainer>
  );
}
