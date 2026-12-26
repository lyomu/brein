import { LicencePage } from '@/components/operations/licence-page';

export const metadata = { title: 'Licence' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <LicencePage id={(await params).id} />;
}
