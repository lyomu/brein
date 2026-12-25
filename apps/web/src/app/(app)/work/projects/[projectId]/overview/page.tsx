import { redirect } from 'next/navigation';

/** The overview is the project's own page now; old links land there. */
export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/work/projects/${projectId}`);
}
