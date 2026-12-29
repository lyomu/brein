'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Icon,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { ApiError, client, errorMessage, unwrap } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleDepartments } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { createWorkflow, deleteWorkflow, KIND_INFO, KINDS, listWorkflows, saveWorkflow, type Kind, type Workflow } from '@/lib/work';
import { pagePath } from '@/lib/company';

interface Row {
  key?: string;
  name: string;
  kind: Kind;
}

const DEFAULT_ID = 'default';

/** Administration → Workflows: the statuses tasks move through, for the workspace and for each department. */
export function WorkflowsAdmin() {
  const me = useMe();
  const mayManage = can(me, 'org.manage');
  const workflows = useData(mayManage ? 'work-workflows' : null, () => listWorkflows(), []);
  const departments = useData(mayManage ? 'departments' : null, () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const [selected, setSelected] = useState(DEFAULT_ID);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState<Record<string, string> | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.workflow_changed') void workflows.reload();
  });

  const all = workflows.data ?? [];
  const current: Workflow | undefined = useMemo(
    () => (selected === DEFAULT_ID ? all.find((w) => w.isDefault) : all.find((w) => w.departmentId === selected)),
    [all, selected],
  );
  const departmentName = departments.data?.find((d) => d.id === selected)?.name;

  useEffect(() => {
    setRows(current ? current.statuses.map((s) => ({ key: s.key, name: s.name, kind: s.kind })) : []);
  }, [current]);

  if (!mayManage) {
    return <p className="p-6 text-sm text-muted-foreground">You need permission to manage the organisation to edit workflows.</p>;
  }

  const removed = (current?.statuses ?? []).filter((s) => !rows.some((r) => r.key === s.key));
  const dirty = JSON.stringify(rows) !== JSON.stringify((current?.statuses ?? []).map((s) => ({ key: s.key, name: s.name, kind: s.kind })));

  function update(i: number, patch: Partial<Row>) {
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function move(i: number, by: number) {
    setRows((all) => {
      const next = [...all];
      const [item] = next.splice(i, 1);
      next.splice(i + by, 0, item!);
      return next;
    });
  }

  async function save(moves?: Record<string, string>) {
    if (!current) return;
    setBusy(true);
    try {
      await saveWorkflow(current.id, {
        statuses: rows.map((r) => ({ key: r.key, name: r.name, kind: r.kind })),
        moves: moves ? Object.entries(moves).map(([key, moveTo]) => ({ key, moveTo })) : undefined,
      });
      setMoving(null);
      toast('Workflow saved.');
      void workflows.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'status_in_use') {
        const kept = rows.filter((r) => r.key);
        setMoving(Object.fromEntries(removed.map((s) => [s.key, kept.find((r) => r.kind === s.kind)?.key ?? kept[0]?.key ?? ''])));
      } else toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    try {
      await createWorkflow(selected);
      void workflows.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function remove() {
    if (!current || !window.confirm('Delete this workflow? Its projects go back to the default and their tasks move to matching statuses.')) return;
    try {
      await deleteWorkflow(current.id);
      void workflows.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <Page
      title="Task statuses"
      description={
        <>
          The statuses a task moves through. Projects use their department&apos;s list, or the default one. For automated steps and
          approvals, use{' '}
          <a href={pagePath('/operations/workflows')} className="underline underline-offset-2">
            Operations → Workflows
          </a>
          .
        </>
      }
    >
        <Field id="wf-for" label="Workflow for" className="max-w-xs"><Select value={selected} onValueChange={setSelected}>
            <SelectTrigger id="wf-for">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_ID}>Everyone (default)</SelectItem>
              {(departments.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                  {all.some((w) => w.departmentId === d.id) ? '' : ' (uses the default)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select></Field>

        {!current && selected !== DEFAULT_ID && (
          <div className="max-w-xl rounded-md border border-border p-4">
            <p className="text-sm text-body">
              {departmentName ?? 'This department'} uses the default workflow. Give it its own to add or rename statuses for its projects only.
            </p>
            <Button className="mt-3" size="sm" onClick={() => void create()}>
              Create a workflow for {departmentName ?? 'this department'}
            </Button>
          </div>
        )}

        {current && (
          <section aria-label="Statuses" className="max-w-2xl">
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li
                  key={r.key ?? `new-${i}`}
                  className={cn('grid grid-cols-[auto_minmax(0,1fr)_10rem_auto_auto_auto] items-center gap-2 rounded-md', dragging === i && 'opacity-50')}
                  draggable
                  onDragStart={(e) => {
                    setDragging(i);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (dragging === null || dragging === i) return;
                    e.preventDefault();
                    move(dragging, i - dragging);
                    setDragging(i);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(null);
                  }}
                >
                  <span className="cursor-grab text-muted-foreground" aria-hidden title="Drag to reorder">
                    <Icon name="drag_indicator" size={18} />
                  </span>
                  <Input aria-label={`Status ${i + 1} name`} value={r.name} maxLength={40} onChange={(e) => update(i, { name: e.target.value })} />
                  <Select value={r.kind} onValueChange={(v) => update(i, { kind: v as Kind })}>
                    <SelectTrigger aria-label={`Status ${i + 1} kind`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {KIND_INFO[k].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${r.name || 'status'} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <Icon name="arrow_upward" size={16} />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${r.name || 'status'} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <Icon name="arrow_downward" size={16} />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.name || 'status'}`} onClick={() => setRows((all) => all.filter((_, j) => j !== i))}>
                    <Icon name="close" size={16} />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setRows((all) => [...all, { name: '', kind: 'started' }])}>
                <Icon name="add" size={16} /> Add status
              </Button>
              <Button size="sm" disabled={busy || !dirty || rows.some((r) => !r.name.trim())} onClick={() => void save()}>
                Save
              </Button>
              {current.departmentId && (
                <Button variant="ghost" size="sm" onClick={() => void remove()}>
                  Delete this workflow
                </Button>
              )}
            </div>
            <dl className="mt-6 space-y-1 text-xs text-muted-foreground">
              <dt className="font-semibold text-foreground">What the kinds mean</dt>
              {KINDS.map((k) => (
                <dd key={k}>
                  <span className="font-medium text-body">{KIND_INFO[k].label}:</span> {KIND_INFO[k].help}
                </dd>
              ))}
              <dd>Keep at least one Not started or Backlog status, one Done and one Cancelled.</dd>
            </dl>
          </section>
        )}

      <Dialog open={moving !== null} onOpenChange={(o) => !o && setMoving(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Move tasks first</DialogTitle>
            <DialogDescription>Some tasks use a status you removed. Choose where they should go.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            {removed.map((s) => (
              <Field key={s.key} id={`wf-move-${s.key}`} label={`Tasks in ${s.name}`}><Select value={moving?.[s.key] ?? ''} onValueChange={(v) => setMoving((m) => ({ ...(m ?? {}), [s.key]: v }))}>
                  <SelectTrigger id={`wf-move-${s.key}`} aria-label={`Move tasks from ${s.name} to`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {rows
                      .filter((r) => r.key)
                      .map((r) => (
                        <SelectItem key={r.key} value={r.key!}>
                          {r.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select></Field>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMoving(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save(moving ?? undefined)}>
              Move tasks and save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
