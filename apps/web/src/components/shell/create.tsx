'use client';

import { useParams } from 'next/navigation';
import { useRouter } from '@/lib/nav';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { InviteDialog } from '@/components/people/invite-dialog';
import { useCreatePage } from '@/components/wiki/wiki-home';
import { NewProjectDialog } from '@/components/work/new-project-dialog';
import { NewTaskDialog } from '@/components/work/new-task-dialog';
import { can, useMe } from '@/lib/session';

import { HelpDialog } from './help-dialog';

type Open = 'task' | 'project' | 'invite' | 'help' | null;

interface Create {
  task: () => void;
  page: () => void;
  project: () => void;
  message: () => void;
  invite: () => void;
  help: () => void;
  /** Goes up each time people are invited, so a list of invitations knows to reload. */
  invited: number;
}

const nothing = () => undefined;
/** Outside the app shell (component tests, the gallery) the buttons show but do nothing. */
const CreateContext = createContext<Create>({ task: nothing, page: nothing, project: nothing, message: nothing, invite: nothing, help: nothing, invited: 0 });

export const useCreate = () => useContext(CreateContext);

/** What the "+" menu, the search box and the page buttons offer. The same list everywhere. */
export function useCreateItems() {
  const create = useCreate();
  const me = useMe();
  return [
    { label: 'New task', icon: 'add_task', run: create.task },
    { label: 'New page', icon: 'note_add', run: create.page },
    { label: 'New project', icon: 'create_new_folder', run: create.project },
    { label: 'New message', icon: 'chat', run: create.message },
    ...(can(me, 'members.invite') ? [{ label: 'Invite people', icon: 'person_add', run: create.invite }] : []),
  ];
}

/** Holds the create forms once, so every button opens the same one over whatever page you are on. */
export function CreateProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const newPage = useCreatePage();
  // On a project's page, a new task starts in that project.
  const projectId = useParams<{ projectId?: string }>()?.projectId;
  const [open, setOpen] = useState<Open>(null);
  const [invited, setInvited] = useState(0);
  const close = useCallback(() => setOpen(null), []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === '/' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen('help');
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const createPage = newPage.create;
  const value = useMemo<Create>(
    () => ({
      task: () => setOpen('task'),
      page: () => void createPage(),
      project: () => setOpen('project'),
      message: () => router.push('/communication/dms?new=1'),
      invite: () => setOpen('invite'),
      help: () => setOpen('help'),
      invited,
    }),
    // createPage only wraps the router, so a fresh copy each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, invited],
  );

  return (
    <CreateContext.Provider value={value}>
      {children}
      {open === 'task' && <NewTaskDialog projectId={projectId} onClose={close} />}
      {open === 'project' && <NewProjectDialog onClose={close} />}
      {open === 'invite' && <InviteDialog onClose={close} onInvited={() => setInvited((n) => n + 1)} />}
      {open === 'help' && <HelpDialog onClose={close} />}
    </CreateContext.Provider>
  );
}
