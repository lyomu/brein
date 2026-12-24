'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormStack,
  Icon,
  Input,
  List,
  ListRow,
  Section,
  StatGroup,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addField, listFields, type CustomField } from '@/lib/engineering';
import { HEALTH_LABEL, listReports } from '@/lib/portfolios';
import { useData } from '@/lib/use-data';
import { canEdit, type Project } from '@/lib/work';
import { PROJECT_STATUS } from './project-details';
import { ProjectDocuments } from './project-documents';
import { ProjectHealth } from './project-health';
import { ProjectMilestones } from './project-milestones';
import { useProject } from './project-shell';

const TYPES: Record<CustomField['type'], string> = { text: 'Text', number: 'Number', date: 'Date', select: 'Choice from a list' };

/** Extra details every task of this project has, such as a cost or a customer. */
function CustomFields({ project }: { project: Project }) {
  const fields = useData(`field-defs-${project.id}`, () => listFields(project.id), [] as CustomField[]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<CustomField['type']>('text');
  const [options, setOptions] = useState('');
  const editable = canEdit(project.access) && !project.archived;
  const list = fields.data ?? [];
  const choices = [...new Set(options.split(',').map((o) => o.trim()).filter(Boolean))];
  if (list.length === 0 && !editable) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await addField(project.id, { name, type, options: type === 'select' ? choices : undefined });
      setOpen(false);
      setName('');
      setOptions('');
      void fields.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Section
      title="Custom fields"
      aria-label="Custom fields"
      description="Extra details each task in this project can have."
      actions={editable && <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Icon name="add" size={16} /> Add field</Button>}
    >
      {list.length > 0 && (
        <List>{list.map((f) => <ListRow key={f.id} title={f.name} detail={f.type === 'select' ? f.options.join(', ') : undefined} meta={TYPES[f.type]} />)}</List>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <form onSubmit={save}>
            <DialogHeader>
              <DialogTitle>Add a custom field</DialogTitle>
              <DialogDescription>It appears on every task in this project.</DialogDescription>
            </DialogHeader>
            <FormStack className="py-4">
              <Field id="cf-name" label="Name"><Input id="cf-name" required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field id="cf-type" label="Type"><Dropdown id="cf-type" value={type} onChange={(v) => setType(v as CustomField['type'])} options={Object.entries(TYPES).map(([value, label]) => ({ value, label }))} /></Field>
              {type === 'select' && <Field id="cf-options" label="Choices" hint="Separate choices with commas."><Input id="cf-options" required placeholder="Small, Medium, Large" value={options} onChange={(e) => setOptions(e.target.value)} /></Field>}
            </FormStack>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!name.trim() || (type === 'select' && choices.length < 2)}>Add field</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

/** What the project is for and where it stands: everything about it except its tasks. */
export function ProjectOverview() {
  const { project } = useProject();
  const reports = useData(`reports-${project.id}`, () => listReports(project.id), []);
  const latest = Array.isArray(reports.data) ? reports.data[0] : undefined;
  return (
    <div className="space-y-10">
      <section aria-label="About" className="space-y-4">
        {project.description ? <FormattedText text={project.description} className="max-w-prose" /> : <p className="text-sm text-muted-foreground">No description yet.</p>}
        {project.labels.length > 0 && (
          <ul aria-label="Tags" className="flex flex-wrap gap-1.5">{project.labels.map((l) => <li key={l}><Badge variant="neutral">{l}</Badge></li>)}</ul>
        )}
        <StatGroup
          stats={[
            { label: 'Status', value: PROJECT_STATUS[project.status], sub: `Owner ${project.ownerName}` },
            { label: 'Tasks done', value: `${project.doneCount} of ${project.taskCount}`, sub: project.taskCount ? `${Math.round((100 * project.doneCount) / project.taskCount)}%` : 'No tasks yet' },
            { label: 'Health', value: latest ? HEALTH_LABEL[latest.health] : 'No report', sub: latest ? `Reported ${shortDate(latest.createdAt)}` : undefined },
            { label: 'Target date', value: shortDate(project.targetDate) || 'Not set', sub: project.startDate ? `Started ${shortDate(project.startDate)}` : undefined },
          ]}
        />
      </section>
      <ProjectMilestones project={project} />
      <ProjectHealth project={project} onReported={() => void reports.reload()} />
      <ProjectDocuments project={project} />
      <CustomFields project={project} />
    </div>
  );
}
