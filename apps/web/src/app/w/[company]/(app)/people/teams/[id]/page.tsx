import { TeamPage } from '@/components/people/unit-page';

export const metadata = { title: 'Team' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TeamPage key={id} id={id} />;
}
