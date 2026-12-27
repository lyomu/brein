'use client';

import { useState } from 'react';
import { Button, Dropdown, EmptyState, Field, FormRow, Input, List, ListRow, Page, Section, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listProviders } from '@/lib/integrations';
import { useMe } from '@/lib/session';
import { changeSummary, repairs, type SupportChange } from '@/lib/support-access';
import { useData } from '@/lib/use-data';
import { getTaskByKey, projectStatuses, type StatusDef, type WorkTask } from '@/lib/work';

const levels = [
  { value: 'none', label: 'Private (only people it is shared with)' },
  { value: 'viewer', label: 'Everyone can view' },
  { value: 'commenter', label: 'Everyone can comment' },
  { value: 'editor', label: 'Everyone can edit' },
];

/**
 * Repairs in a support session (ADR 0050): only the ones the workspace allowed. Each is a single, narrow change, kept with what it
 * was before and after, and listed for the workspace's admins in Administration > Support access.
 */
export function SupportRepairsPage() {
  const me = useMe();
  const allowed = me.support?.repairs ?? [];
  const mine = useData('support-repairs', () => repairs.mine(), { repairs: [], changes: [] });
  const [changes, setChanges] = useState<SupportChange[]>([]);
  const made = [...(mine.data?.changes ?? []), ...changes.filter((c) => !(mine.data?.changes ?? []).some((m) => m.id === c.id))];

  // Every repair goes through here: it says what changed, and adds it to the list below.
  const run = async (work: () => Promise<SupportChange>) => {
    try {
      const c = await work();
      setChanges((now) => [...now, c]);
      toast.success(c.label);
      return true;
    } catch (e) {
      toast(errorMessage(e));
      return false;
    }
  };

  if (allowed.length === 0) {
    return (
      <Page title="Repairs">
        <EmptyState icon="build" title="No repairs allowed" description="The workspace gave read-only access. Ask its admins if a repair is needed." />
      </Page>
    );
  }
  return (
    <Page title="Repairs" description="Only the repairs the workspace allowed. Each one is kept with what it was before and after, and the workspace's admins see it.">
      {allowed.includes('restore') && <Restore run={run} />}
      {allowed.includes('workflow') && <Workflow run={run} />}
      {allowed.includes('sharing') && <Sharing run={run} />}
      {allowed.includes('integrations') && <Integrations run={run} />}
      <Section title="Repairs made in this session">
        {made.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <List aria-label="Repairs made">
            {made.map((c) => (
              <ListRow key={c.id} title={c.label} detail={changeSummary(c)} meta={new Date(c.madeAt).toLocaleTimeString()} />
            ))}
          </List>
        )}
      </Section>
    </Page>
  );
}

type Run = (work: () => Promise<SupportChange>) => Promise<boolean>;

function Restore({ run }: { run: Run }) {
  const trash = useData('support-trash', () => repairs.trash(), { projects: [], pages: [] });
  const items = [
    ...(trash.data?.projects ?? []).map((p) => ({ id: p.id, title: `${p.key} ${p.name}`, kind: 'Archived project', at: p.archivedAt, project: true })),
    ...(trash.data?.pages ?? []).map((p) => ({ id: p.id, title: p.title, kind: 'Deleted wiki page', at: p.deletedAt, project: false })),
  ];
  return (
    <Section title="Restore" description="Archived projects and deleted wiki pages that were shared with the workspace. Deleted tasks can't be brought back.">
      {!trash.data ? (
        <p className="text-sm text-muted-foreground">{trash.error ?? 'Loading…'}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing to restore.</p>
      ) : (
        <List aria-label="Can be restored">
          {items.map((i) => (
            <ListRow
              key={i.id}
              title={i.title}
              detail={`${i.kind} · ${new Date(i.at).toLocaleString()}`}
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Restore ${i.title}`}
                  onClick={async () => {
                    if (await run(() => (i.project ? repairs.restoreProject(i.id) : repairs.restorePage(i.id)))) await trash.reload();
                  }}
                >
                  Restore
                </Button>
              }
            />
          ))}
        </List>
      )}
    </Section>
  );
}

function Workflow({ run }: { run: Run }) {
  const people = useData('support-people', () => repairs.people(), []);
  const [key, setKey] = useState('');
  const [task, setTask] = useState<WorkTask | null>(null);
  const [statuses, setStatuses] = useState<StatusDef[]>([]);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const options = [{ value: '', label: 'Choose a person' }, ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name }))];

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const t = await getTaskByKey(key.trim().toUpperCase());
      setTask(t);
      setStatus(t.status);
      setStatuses(await projectStatuses(t.projectId));
    } catch (err) {
      setTask(null);
      toast(errorMessage(err));
    }
  };

  return (
    <Section title="Tasks" description="Move a task to another status, or hand someone's open tasks to another person. Followers aren't notified and workflow rules don't run.">
      <form onSubmit={find}>
        <FormRow className="items-end">
          <Field id="repair-task" label="Task key" className="w-48">
            <Input id="repair-task" placeholder="ENG-12" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary" disabled={!key.trim()}>
            Find
          </Button>
        </FormRow>
      </form>
      {task && (
        <FormRow className="mt-3 items-end">
          <Field id="repair-status" label={`Status of ${task.key} ${task.title}`} className="w-72">
            <Dropdown id="repair-status" value={status} options={statuses.map((s) => ({ value: s.key, label: s.name }))} onChange={setStatus} />
          </Field>
          <Button
            disabled={status === task.status}
            onClick={async () => {
              if (await run(() => repairs.taskStatus(task.id, status))) setTask({ ...task, status });
            }}
          >
            Move task
          </Button>
        </FormRow>
      )}
      <FormRow className="mt-6 items-end">
        <Field id="repair-from" label="Open tasks of" className="w-56">
          <Dropdown id="repair-from" value={from} options={options} onChange={setFrom} />
        </Field>
        <Field id="repair-to" label="Give them to" className="w-56">
          <Dropdown id="repair-to" value={to} options={options} onChange={setTo} />
        </Field>
        <Button disabled={!from || !to || from === to} onClick={() => void run(() => repairs.reassign(from, to))}>
          Reassign
        </Button>
      </FormRow>
    </Section>
  );
}

function Sharing({ run }: { run: Run }) {
  const shared = useData('support-shared', () => repairs.shared(), { projects: [], pages: [] });
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const items = [
    ...(shared.data?.projects ?? []).map((p) => ({ id: p.id, title: `${p.key} ${p.name}`, kind: 'Project', level: p.workspaceAccess, project: true })),
    ...(shared.data?.pages ?? []).map((p) => ({ id: p.id, title: p.title, kind: 'Wiki page', level: p.workspaceAccess, project: false })),
  ];
  return (
    <Section title="Sharing" description="Who in the workspace can see a project or wiki page. Making one private takes it out of your reach too.">
      {!shared.data ? (
        <p className="text-sm text-muted-foreground">{shared.error ?? 'Loading…'}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing is shared with the workspace.</p>
      ) : (
        <List aria-label="Shared with the workspace">
          {items.map((i) => {
            const level = chosen[i.id] ?? i.level;
            return (
              <ListRow
                key={i.id}
                title={i.title}
                detail={i.kind}
                actions={
                  <span className="flex items-center gap-2">
                    <Dropdown
                      id={`level-${i.id}`}
                      aria-label={`Who can see ${i.title}`}
                      value={level}
                      options={levels}
                      onChange={(v) => setChosen({ ...chosen, [i.id]: v })}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={level === i.level}
                      onClick={async () => {
                        if (await run(() => (i.project ? repairs.projectAccess(i.id, level) : repairs.pageAccess(i.id, level)))) await shared.reload();
                      }}
                    >
                      Save
                    </Button>
                  </span>
                }
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}

function Integrations({ run }: { run: Run }) {
  const providers = useData('support-integrations', () => listProviders(), []);
  const connections = (providers.data ?? []).flatMap((p) => p.connections.map((c) => ({ ...c, providerName: p.name })));
  return (
    <Section title="Integrations" description="Run a connection's sync again, as the person who connected it. A stopped connection starts again if it works.">
      {!providers.data ? (
        <p className="text-sm text-muted-foreground">{providers.error ?? 'Loading…'}</p>
      ) : connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">No connections.</p>
      ) : (
        <List aria-label="Connections">
          {connections.map((c) => (
            <ListRow
              key={c.id}
              title={`${c.providerName} · ${c.account}`}
              detail={`${c.status}${c.lastError ? ` · ${c.lastError}` : ''} · connected by ${c.connectedByName}`}
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Sync ${c.providerName} ${c.account} again`}
                  onClick={async () => {
                    if (await run(() => repairs.syncIntegration(c.id))) await providers.reload();
                  }}
                >
                  Sync again
                </Button>
              }
            />
          ))}
        </List>
      )}
    </Section>
  );
}
