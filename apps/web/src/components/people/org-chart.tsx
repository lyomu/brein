'use client';

import Link from '@/lib/nav';
import { useMemo, useRef, useState } from 'react';
import { Button, EmptyState, Icon, Input, Segmented } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, unwrap, type Department } from '@/lib/api';
import { longDate, type Organisation, type OrgChartNode } from '@/lib/people';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

export type TreeNode = {
  id: string;
  kind: 'person' | 'department';
  label: string;
  sub?: string | null;
  person?: OrgChartNode;
  children: TreeNode[];
};

/** One empty list, so a chart that hasn't loaded yet doesn't rebuild its tree on every render. */
const NOBODY: OrgChartNode[] = [];

const byLabel = (a: TreeNode, b: TreeNode) => (a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === 'department' ? -1 : 1);

function sortTree(nodes: TreeNode[]) {
  nodes.sort(byLabel);
  nodes.forEach((n) => sortTree(n.children));
  return nodes;
}

const personNode = (p: OrgChartNode): TreeNode => ({ id: p.membershipId, kind: 'person', label: p.name, sub: p.jobTitle, person: p, children: [] });

/** The reporting tree: people with no manager in the chart are at the top. */
export function buildOrgTree(people: OrgChartNode[]): TreeNode[] {
  const byId = new Map(people.map((p) => [p.membershipId, personNode(p)]));
  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    const manager = node.person!.managerId ? byId.get(node.person!.managerId) : undefined;
    (manager && manager !== node ? manager.children : roots).push(node);
  }
  return sortTree(roots);
}

/** Departments, nested, with their people inside; people in no department at the end. */
export function buildDepartmentTree(people: OrgChartNode[], departments: Department[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(departments.map((d) => [d.id, { id: `d-${d.id}`, kind: 'department', label: d.name, children: [] }]));
  const roots: TreeNode[] = [];
  for (const d of departments) {
    const node = nodes.get(d.id)!;
    const parent = d.parentId ? nodes.get(d.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const none: TreeNode = { id: 'd-none', kind: 'department', label: 'No department', children: [] };
  for (const p of people) (p.departmentId && nodes.get(p.departmentId) ? nodes.get(p.departmentId)!.children : none.children).push(personNode(p));
  const count = (n: TreeNode): number => n.children.reduce((s, c) => s + (c.kind === 'person' ? 1 : count(c)), 0);
  for (const n of nodes.values()) n.sub = `${count(n)} ${count(n) === 1 ? 'person' : 'people'}`;
  none.sub = `${none.children.length} ${none.children.length === 1 ? 'person' : 'people'}`;
  // Departments with nobody in them, at any depth, stay out of the way.
  const prune = (list: TreeNode[]): TreeNode[] => list.filter((n) => n.kind === 'person' || count(n) > 0).map((n) => ({ ...n, children: prune(n.children) }));
  sortTree(none.children);
  return [...sortTree(prune(roots)), ...(none.children.length ? [none] : [])];
}

function countPeople(node: TreeNode): number {
  return node.children.reduce((s, c) => s + (c.kind === 'person' ? 1 : 0) + countPeople(c), 0);
}

/** Visible nodes in order, with their depth and parent, for keyboard moves. */
function flatten(nodes: TreeNode[], open: Set<string>, depth = 1, parent: string | null = null, out: { node: TreeNode; depth: number; parent: string | null }[] = []) {
  for (const n of nodes) {
    out.push({ node: n, depth, parent });
    if (open.has(n.id)) flatten(n.children, open, depth + 1, n.id, out);
  }
  return out;
}

function ancestorsOf(nodes: TreeNode[], id: string, path: string[] = []): string[] | null {
  for (const n of nodes) {
    if (n.id === id) return path;
    const hit = ancestorsOf(n.children, id, [...path, n.id]);
    if (hit) return hit;
  }
  return null;
}

function allIds(nodes: TreeNode[], out = new Set<string>()) {
  for (const n of nodes) if (n.children.length) { out.add(n.id); allIds(n.children, out); }
  return out;
}

/** People → Org chart, in the style of Rippling: an expandable tree by manager or by department, search, and the chart as it was on a past date. */
export function OrgChart() {
  const [view, setView] = useState<'manager' | 'department'>('manager');
  const [layout, setLayout] = useState<'tree' | 'list'>('tree');
  const [asOf, setAsOf] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ tree: TreeNode[]; open: Set<string> } | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);

  const query = { asOf: asOf || undefined, organisationId: organisation || undefined };
  const chart = useData<OrgChartNode[]>(`org-chart-${asOf}-${organisation}`, () => unwrap(client.GET('/api/v1/org/chart', { params: { query } })), []);
  const departments = useData<Department[]>('departments', () => unwrap(client.GET('/api/v1/departments')), []);
  const orgs = useData<Organisation[]>('organisations', () => unwrap(client.GET('/api/v1/organisations')), []);

  const people = chart.data ?? NOBODY;
  const tree = useMemo(() => {
    if (view === 'manager') return buildOrgTree(people);
    const ds = (departments.data ?? []).filter((d) => !organisation || d.organisationId === organisation);
    return buildDepartmentTree(people, ds);
  }, [view, people, departments.data, organisation]);

  // The top two levels start open, and again whenever the tree's shape changes.
  const opened = useMemo(() => new Set(tree.flatMap((n) => [n.id, ...n.children.filter((c) => c.children.length).map((c) => c.id)])), [tree]);
  const expanded = custom && custom.tree === tree ? custom.open : opened;
  const setOpen = (next: Set<string> | ((prev: Set<string>) => Set<string>)) =>
    setCustom({ tree, open: typeof next === 'function' ? next(expanded) : next });
  const visible = flatten(tree, expanded);
  const byId = new Map(people.map((p) => [p.membershipId, p]));
  const chosen = selected ? byId.get(selected) : undefined;
  const nameOf = (id: string | null | undefined) => (id ? byId.get(id)?.name : undefined);

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function focus(id: string) {
    setFocused(id);
    requestAnimationFrame(() => treeRef.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus());
  }

  function jumpTo(text: string) {
    const q = text.trim().toLowerCase();
    if (!q) return;
    const hit = people.find((p) => p.name.toLowerCase().includes(q)) ?? people.find((p) => p.jobTitle?.toLowerCase().includes(q));
    if (!hit) return;
    const path = ancestorsOf(tree, hit.membershipId) ?? [];
    setOpen((prev) => new Set([...prev, ...path]));
    setSelected(hit.membershipId);
    setLayout('tree');
    focus(hit.membershipId);
  }

  function onKey(e: React.KeyboardEvent, i: number) {
    const row = visible[i]!;
    const n = row.node;
    const move = (j: number) => visible[j] && focus(visible[j]!.node.id);
    switch (e.key) {
      case 'ArrowDown': move(i + 1); break;
      case 'ArrowUp': move(i - 1); break;
      case 'Home': move(0); break;
      case 'End': move(visible.length - 1); break;
      case 'ArrowRight':
        if (n.children.length && !expanded.has(n.id)) toggle(n.id);
        else if (n.children.length) move(i + 1);
        else return;
        break;
      case 'ArrowLeft':
        if (n.children.length && expanded.has(n.id)) toggle(n.id);
        else if (row.parent) focus(row.parent);
        else return;
        break;
      case 'Enter':
      case ' ':
        if (n.kind === 'person') setSelected(n.id);
        else toggle(n.id);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function renderNodes(nodes: TreeNode[], depth: number): React.ReactNode {
    return nodes.map((n) => {
      const index = visible.findIndex((v) => v.node.id === n.id);
      const isOpen = expanded.has(n.id);
      const total = countPeople(n);
      const p = n.person;
      return (
        <li
          key={n.id}
          role="treeitem"
          aria-level={depth}
          aria-expanded={n.children.length ? isOpen : undefined}
          aria-selected={n.kind === 'person' ? selected === n.id : undefined}
          aria-label={n.kind === 'person' ? `${n.label}${n.sub ? `, ${n.sub}` : ''}${total ? `, ${total} below` : ''}` : `${n.label}, ${n.sub ?? ''}`}
          data-node={n.id}
          tabIndex={(focused ?? visible[0]?.node.id) === n.id ? 0 : -1}
          onKeyDown={(e) => { if (e.target === e.currentTarget) onKey(e, index); }}
          onFocus={(e) => { if (e.target === e.currentTarget) setFocused(n.id); }}
          className="outline-none focus-visible:[&>div>div]:ring-2 focus-visible:[&>div>div]:ring-ring"
        >
          <div className="flex items-center gap-2 py-1">
            {n.children.length > 0 ? (
              <button type="button" tabIndex={-1} aria-hidden className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary" onClick={() => toggle(n.id)}>
                <Icon name={isOpen ? 'expand_more' : 'chevron_right'} size={18} />
              </button>
            ) : (
              <span className="size-8 shrink-0" aria-hidden />
            )}
            <div
              className={`flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2 ${selected === n.id ? 'border-primary' : 'border-border'} hover:border-primary`}
              onClick={() => (n.kind === 'person' ? setSelected(n.id) : toggle(n.id))}
            >
              {p ? (
                <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="md" presence={!asOf} />
              ) : (
                <span className="flex size-8 items-center justify-center rounded-md bg-secondary text-muted-foreground" aria-hidden><Icon name="corporate_fare" size={18} /></span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{n.label}</p>
                {n.sub && <p className="truncate text-xs text-muted-foreground">{n.sub}</p>}
              </div>
              {n.kind === 'person' && total > 0 && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {n.children.length} direct{total > n.children.length ? ` · ${total} in total` : ''}
                </span>
              )}
            </div>
          </div>
          {isOpen && n.children.length > 0 && (
            <ul role="group" className="ml-4 border-l border-border pl-4">
              {renderNodes(n.children, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  const anyLines = view === 'department' || people.some((p) => p.managerId);

  return (
    <PageContainer>
      <PageHeader title="Org chart" description={asOf ? `As it was on ${longDate(asOf)}.` : 'Who reports to whom, and where everyone sits.'} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); jumpTo(search); }} className="flex items-center gap-1">
          <Input type="search" aria-label="Find someone in the chart" placeholder="Find someone" className="w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Button type="submit" size="sm" variant="secondary">Find</Button>
        </form>
        <Segmented label="Arrange by" value={view} onChange={setView} options={[{ value: 'manager', label: 'Manager' }, { value: 'department', label: 'Department' }]} />
        {(orgs.data?.length ?? 0) > 1 && (
          <>
            <label htmlFor="chart-org" className="sr-only">Organisation</label>
            <select id="chart-org" className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground" value={organisation} onChange={(e) => setOrganisation(e.target.value)}>
              <option value="">All organisations</option>
              {(orgs.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </>
        )}
        <label htmlFor="chart-asof" className="text-xs text-muted-foreground">As of</label>
        <Input id="chart-asof" type="date" className="w-40" max={new Date().toISOString().slice(0, 10)} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        {asOf && <Button size="sm" variant="ghost" onClick={() => setAsOf('')}>Today</Button>}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(allIds(tree))}>Expand all</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(new Set())}>Collapse all</Button>
          <Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'tree', label: 'Tree' }, { value: 'list', label: 'List' }]} />
        </div>
      </div>

      {asOf && (
        <p className="mb-3 flex items-center gap-2 rounded-md bg-info-subtle px-3 py-2 text-sm text-info-subtle-foreground">
          <Icon name="history" size={16} /> A past chart, built from job history. History before 26 December 2026 holds only when each person joined.
        </p>
      )}
      {chart.error && <p role="alert" className="text-sm text-destructive">{chart.error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 rounded-xl border border-border bg-card p-4">
          {!chart.data ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : people.length === 0 ? (
            <EmptyState icon="account_tree" title="Nobody here" description={asOf ? 'Nobody had joined by that date.' : 'Nobody matches.'} />
          ) : !anyLines ? (
            <EmptyState icon="account_tree" title="No reporting lines yet" description="Once people have managers on their profiles, the chart builds itself. Or arrange it by department." />
          ) : layout === 'tree' ? (
            <ul role="tree" aria-label="Org chart" ref={treeRef}>{renderNodes(tree, 1)}</ul>
          ) : (
            <table className="w-full text-sm">
              <caption className="sr-only">Everyone and who they report to</caption>
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-1 font-medium">Name</th>
                  <th scope="col" className="py-1 font-medium">Title</th>
                  <th scope="col" className="py-1 font-medium">Department</th>
                  <th scope="col" className="py-1 font-medium">Reports to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {[...people].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
                  <tr key={p.membershipId}>
                    <td className="py-1.5"><Link className="text-foreground hover:underline" href={`/people/${p.membershipId}`}>{p.name}</Link></td>
                    <td className="py-1.5 text-body">{p.jobTitle ?? '—'}</td>
                    <td className="py-1.5 text-body">{p.departmentName ?? '—'}</td>
                    <td className="py-1.5 text-body">{nameOf(p.managerId) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <aside aria-label="Selected person" className="rounded-xl border border-border bg-card p-4 lg:sticky lg:top-4 lg:self-start">
          {chosen ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <PersonAvatar membershipId={chosen.membershipId} name={chosen.name} photoFileId={chosen.photoFileId} size="lg" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{chosen.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{chosen.jobTitle ?? 'No title'}</p>
                </div>
              </div>
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Department</dt><dd className="truncate text-foreground">{chosen.departmentName ?? '—'}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Reports to</dt><dd className="truncate text-foreground">{nameOf(chosen.managerId) ?? '—'}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Direct reports</dt><dd className="text-foreground">{people.filter((p) => p.managerId === chosen.membershipId).length}</dd></div>
              </dl>
              <Button size="sm" asChild className="w-full"><Link href={`/people/${chosen.membershipId}`}>View profile</Link></Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Pick someone to see who they are and how to reach them.</p>
          )}
        </aside>
      </div>
    </PageContainer>
  );
}
