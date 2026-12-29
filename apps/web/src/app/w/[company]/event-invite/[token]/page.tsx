import { GuestInvite } from '@/components/calendar/guest-invite';

export const metadata = { title: 'Invitation' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GuestInvite token={token} />;
}
