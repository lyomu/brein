import { ProfilePage } from '@/components/people/profile-page';
import { parseProfileTab } from '@/lib/people';

export const metadata = { title: 'Profile' };

export default async function Page({ params, searchParams }: {
  params: Promise<{ membershipId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { membershipId } = await params;
  const { tab } = await searchParams;
  return <ProfilePage key={membershipId} membershipId={membershipId} initialTab={parseProfileTab(tab)} />;
}
