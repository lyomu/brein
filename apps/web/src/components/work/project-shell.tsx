'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Icon,
  Input,
  Page,
  TabNav,
  TabNavItem,
  toast,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { saveAsTemplate } from '@/lib/portfolios';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';
import { archiveProject, canEdit, getProject, getTask, taskHref, type Project } from '@/lib/work';
import { ProjectAi } from './project-ai';
import { ProjectIcon } from './project-bits';
import { ProjectDetails } from './project-details';
import { ProjectShare } from './project-share';

interface ProjectContext {
  project: Project;
  reload: () => void;
  /** Goes up when something outside the tab (the AI's plan) has added tasks. */
  version: number;
}
const Context = createContext<ProjectContext | null>(null);

/** The project whose tab is open. */
export function useProject(): ProjectContext {
  const value = useContext(Context);
  if (!value) throw new Error('useProject needs a ProjectShell around it');
  return value;
}

const TABS = [
  { path: '', label: 'Overview' },
  { path: '/activity', label: 'Activity' },
  { path: '/tasks', label: 'Tasks' },
];

function SaveTemplate({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [name, setName] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await saveAsTemplate(project.id, name);
      setName('');
      onOpenChange(false);
      toast('Saved as a template. Choose it when you start a project.');
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>Save as a template</DialogTitle>
            <DialogDescription>Keeps the tasks and milestones, without people, comments or progress.</DialogDescription>
          </DialogHeader>
          <Field id="tpl-name" label="Template name" className="py-4">
            <Input id="tpl-name" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!name.trim()}>Save template</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What every tab of a project shares: its name, its tabs, and the actions on the project as a whole. */
export function ProjectShell({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: project, error, reload } = useData(`work-project-${projectId}`, () => getProject(projectId), null as Project | null);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [dialog, setDialog] = useState<'share' | 'details' | 'template' | null>(null);
  const [version, setVersion] = useState(0);
  const [redirecting, setRedirecting] = useState(false);

  // Links from before tasks had their own page (?task=<id>) go to the task.
  useEffect(() => {
    const oldTask = new URLSearchParams(window.location.search).get('task');
    if (!oldTask) return;
    setRedirecting(true);
    getTask(oldTask).then((t) => router.replace(taskHref(t.key)), () => setRedirecting(false));
  }, [router]);

  useRealtimeEvent((e) => {
    if ((e.type === 'work.project_changed' || e.type === 'work.task_changed') && (!e.payload.projectId || e.payload.projectId === projectId)) void reload();
  });
  const refresh = useCallback(() => void reload(), [reload]);
  const value = useMemo(() => (project ? { project, reload: refresh, version } : null), [project, refresh, version]);

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1">
      <Link href="/work/projects" className="hover:underline">Projects</Link>
      {project && !redirecting && (
        <>
          <Icon name="chevron_right" size={16} />
          <span className="inline-flex items-center gap-1 text-foreground"><ProjectIcon icon={project.icon} color={project.color} size={14} /> {project.name}</span>
        </>
      )}
    </nav>
  );
  if (!project || !value || redirecting) {
    return (
      <Page title={redirecting ? 'Task' : 'Project'} breadcrumb={breadcrumb}>
        {error && !redirecting ? (
          <EmptyState icon="deployed_code" title="This project can't be opened" description={error} cta={{ label: 'See all projects', href: '/work/projects' }} />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Loading…</p>
        )}
      </Page>
    );
  }

  const owner = project.access === 'owner';
  const editable = canEdit(project.access) && !project.archived;
  const base = `/work/projects/${projectId}`;
  const show = (d: typeof dialog) => (open: boolean) => setDialog(open ? d : null);

  async function setArchived(archive: boolean) {
    try {
      await archiveProject(projectId, archive);
      toast(archive ? 'Project archived. It is now read-only.' : 'Project restored.');
      refresh();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <Context.Provider value={value}>
      <Page
        breadcrumb={breadcrumb}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <ProjectIcon icon={project.icon} color={project.color} size={22} /> {project.name} <Badge variant="neutral">{project.key}</Badge>
            {project.archived && <Badge variant="neutral">Archived</Badge>}
          </span>
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Copy link to project"
              onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${base}`).then(() => toast('Link copied.'), () => undefined)}
            >
              <Icon name="link" size={18} />
            </Button>
            {!project.archived && <ProjectAi project={project} onCreated={() => { setVersion((v) => v + 1); refresh(); }} />}
            {owner && (
              <Button variant="secondary" size="sm" onClick={() => setDialog('share')}>
                <Icon name="share" size={16} /> Share
              </Button>
            )}
            {(owner || editable) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Project actions">
                    <Icon name="more_horiz" size={18} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {owner && !project.archived && <DropdownMenuItem onSelect={() => setDialog('details')}><Icon name="edit" size={16} /> Edit details</DropdownMenuItem>}
                  {editable && <DropdownMenuItem onSelect={() => setDialog('template')}><Icon name="content_copy" size={16} /> Save as a template</DropdownMenuItem>}
                  {owner && (
                    <DropdownMenuItem onSelect={() => void setArchived(!project.archived)}>
                      <Icon name={project.archived ? 'unarchive' : 'archive'} size={16} /> {project.archived ? 'Restore project' : 'Archive project'}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
        toolbar={
          <TabNav label="Project">
            {TABS.map((t) => (
              <TabNavItem key={t.path} current={pathname === `${base}${t.path}` || (t.path === '/tasks' && /\/(timeline|backlog|gallery)$/.test(pathname))}>
                <Link href={`${base}${t.path}`}>{t.label}</Link>
              </TabNavItem>
            ))}
          </TabNav>
        }
      >
        {children}
      </Page>
      <ProjectShare projectId={projectId} open={dialog === 'share'} members={members.data ?? []} onOpenChange={show('share')} onSaved={refresh} />
      <ProjectDetails project={project} open={dialog === 'details'} onOpenChange={show('details')} onSaved={refresh} />
      <SaveTemplate project={project} open={dialog === 'template'} onOpenChange={show('template')} />
    </Context.Provider>
  );
}
