'use client';

import '@xyflow/react/dist/base.css';

import { Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, type Connection, type Edge, type Node, type NodeProps, type OnEdgesChange, type OnNodesChange } from '@xyflow/react';
import { useMemo } from 'react';

import { Badge, cn, Icon } from '@company-brain/design-system';

import { exitsOf, STEP_INFO, summary } from '@/lib/workflow-graph';
import type { Graph, Problem, Step } from '@/lib/workflows';

type Exit = 'next' | 'yes' | 'no' | 'rejected';
type StepNode = Node<{ step: Step; first: boolean; text: string; problems: number }, 'step'>;

function StepCard({ data, selected }: NodeProps<StepNode>) {
  const { step, first, text, problems } = data;
  const info = STEP_INFO[step.type];
  const exits = exitsOf(step.type);
  return (
    <div className={cn('w-60 rounded-lg border bg-card px-3 py-2.5 shadow-sm', selected ? 'border-primary ring-1 ring-primary' : 'border-border', problems > 0 && 'border-destructive')}>
      <Handle type="target" position={Position.Top} className="!size-2.5 !border-border !bg-muted-foreground" />
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon name={info.icon} size={14} /> {info.label}
        {first && <Badge variant="outline" className="ml-auto">First</Badge>}
        {problems > 0 && <Badge variant="danger" className={first ? '' : 'ml-auto'}>{problems}</Badge>}
      </p>
      <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground">{text}</p>
      {exits.length > 1 && (
        <div className="mt-2 flex justify-between text-xs text-muted-foreground">
          {exits.map((e) => <span key={e.key}>{e.label.replace(/^If /, '')}</span>)}
        </div>
      )}
      {exits.map((e, i) => (
        <Handle
          key={e.key}
          id={e.key}
          type="source"
          position={Position.Bottom}
          style={exits.length > 1 ? { left: `${(i + 1) * (100 / (exits.length + 1))}%` } : undefined}
          className={cn('!size-2.5 !border-border', e.key === 'no' || e.key === 'rejected' ? '!bg-destructive' : '!bg-primary')}
        />
      ))}
    </div>
  );
}

const nodeTypes = { step: StepCard };

/**
 * The graph drawn as boxes and arrows. Drag a box to move it, drag from a dot at the bottom of a box
 * to another box to connect them, and select an arrow or box and press Delete to remove it.
 */
export function GraphCanvas(props: {
  graph: Graph; selected: string | null; problems: Problem[]; names: Record<string, string>;
  onSelect: (id: string | null) => void; onChange: (g: Graph) => void; onRemove: (id: string) => void;
}) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ graph, selected, problems, names, onSelect, onChange, onRemove }: Parameters<typeof GraphCanvas>[0]) {
  const nodes: StepNode[] = useMemo(() => graph.steps.map((s) => ({
    id: s.id,
    type: 'step',
    position: { x: s.x ?? 0, y: s.y ?? 0 },
    selected: s.id === selected,
    data: { step: s, first: graph.start === s.id, text: summary(s, names), problems: problems.filter((p) => p.stepId === s.id).length },
  })), [graph, selected, problems, names]);

  const edges: Edge[] = useMemo(() => graph.steps.flatMap((s) => exitsOf(s.type).filter((e) => s[e.key]).map((e) => ({
    id: `${s.id}:${e.key}`,
    source: s.id,
    sourceHandle: e.key,
    target: s[e.key]!,
    label: exitsOf(s.type).length > 1 ? e.label.replace(/^If /, '') : undefined,
    markerEnd: { type: MarkerType.ArrowClosed },
    className: e.key === 'no' || e.key === 'rejected' ? 'wf-edge-alt' : 'wf-edge',
  }))), [graph]);

  const onNodesChange: OnNodesChange<StepNode> = (changes) => {
    let g = graph;
    for (const c of changes.toArray()) {
      if (c.type === 'position' && c.position && !c.dragging) {
        g = { ...g, steps: g.steps.map((s) => (s.id === c.id ? { ...s, x: Math.round(c.position!.x), y: Math.round(c.position!.y) } : s)) };
      } else if (c.type === 'position' && c.position && c.dragging) {
        // Move while dragging without saving every pixel: the final position is saved when the drag ends.
        g = { ...g, steps: g.steps.map((s) => (s.id === c.id ? { ...s, x: c.position!.x, y: c.position!.y } : s)) };
      } else if (c.type === 'select' && c.selected) {
        onSelect(c.id);
      } else if (c.type === 'remove') {
        onRemove(c.id);
        return;
      }
    }
    if (g !== graph) onChange(g);
  };

  const onEdgesChange: OnEdgesChange = (changes) => {
    let g = graph;
    for (const c of changes.toArray()) {
      if (c.type !== 'remove') continue;
      const [from, exit] = c.id.split(':') as [string, Exit];
      g = { ...g, steps: g.steps.map((s) => (s.id === from ? { ...s, [exit]: null } : s)) };
    }
    if (g !== graph) onChange(g);
  };

  function onConnect(c: Connection) {
    if (!c.source || !c.target || c.source === c.target) return;
    const exit = (c.sourceHandle ?? 'next') as Exit;
    onChange({ ...graph, steps: graph.steps.map((s) => (s.id === c.source ? { ...s, [exit]: c.target } : s)) });
  }

  return (
    <div className="wf-canvas h-[34rem] overflow-hidden rounded-lg border border-border bg-background" aria-label="Workflow canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onPaneClick={() => onSelect(null)}
        deleteKeyCode={['Delete', 'Backspace']}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.3}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
