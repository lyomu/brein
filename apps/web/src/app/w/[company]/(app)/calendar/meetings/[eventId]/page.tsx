import { MeetingPage } from '@/components/planning/meeting-panel';

export const metadata = { title: 'Meeting' };

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  return <MeetingPage eventId={(await params).eventId} />;
}
