import { Card, CardDescription, CardHeader, CardTitle, EmptyState, MetricCard } from '@company-brain/design-system';

import { MailCard } from '@/components/mail/mail-card';
import { PageContainer, PageHeader } from '@/components/shell/page-header';

export const metadata = { title: 'Overview' };

/* Placeholder content: shows the layout of a role-aware home (blueprint §7.4). */
export default function OverviewPage() {
  return (
    <PageContainer>
      <PageHeader title="Overview" description="Placeholder home. Real data arrives with the foundation and modules." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Active projects" value="12" icon="folder_open" trend="+2" sub="this month" />
        <MetricCard label="Tasks due this week" value="34" icon="task_alt" tone="info" />
        <MetricCard
          label="Overdue tasks"
          value="5"
          icon="schedule"
          tone="warning"
          trend="+3"
          trendDirection="up"
          trendPositive={false}
          sub="vs last week"
        />
        <MetricCard label="Pending approvals" value="3" icon="approval" tone="success" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>My work</CardTitle>
            <CardDescription>Tasks assigned to you, by priority.</CardDescription>
          </CardHeader>
          <EmptyState icon="task_alt" title="No tasks yet" description="Tasks appear here once Work is built." className="py-10" />
        </Card>
        <MailCard />
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Company AI briefing</CardTitle>
            <CardDescription>A cited summary of what changed.</CardDescription>
          </CardHeader>
          <EmptyState icon="auto_awesome" title="Not connected" description="Briefings arrive with the AI platform." className="py-10" />
        </Card>
      </div>
    </PageContainer>
  );
}
