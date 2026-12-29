import { TaskPage } from '@/components/work/task-page';

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  return { title: decodeURIComponent((await params).key).toUpperCase() };
}

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <TaskPage taskKey={decodeURIComponent(key)} />;
}
