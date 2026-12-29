import { redirect } from 'next/navigation';

/** The overview is the project's own page now; old links land there. */
export default async function Page({ params }: { params: Promise<{ company: string; projectId: string }> }) {
  const { company, projectId } = await params;
  redirect(`/w/${company}/work/projects/${projectId}`);
}
