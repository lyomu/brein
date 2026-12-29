import { WorkflowEditor } from '@/components/workflows/workflow-editor';

export const metadata = { title: 'Workflow' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <WorkflowEditor id={(await params).id} />;
}
