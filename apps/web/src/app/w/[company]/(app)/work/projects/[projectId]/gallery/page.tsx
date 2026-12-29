import { redirect } from 'next/navigation';

/** Gallery is a view inside the Tasks tab now; old links land there. */
export default async function Page({ params }: { params: Promise<{ company: string; projectId: string }> }) {
  const { company, projectId } = await params;
  redirect(`/w/${company}/work/projects/${projectId}/tasks?view=gallery`);
}
