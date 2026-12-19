import { GalleryPage } from '@/components/planning/gallery-page';

export const metadata = { title: 'Gallery' };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <GalleryPage projectId={projectId} />;
}
