import { redirect } from 'next/navigation';

/** Timeline is a view inside the Tasks tab now; old links land there. */
export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/work/projects/${projectId}/tasks?view=timeline`);
}
