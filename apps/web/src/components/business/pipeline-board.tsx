'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { cn, Heading } from '@company-brain/design-system';

import { ActionMenu, words } from '@/components/records/parts';
import { type Opportunity } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/money';

export const STAGES = ['prospecting', 'proposal', 'negotiation', 'won', 'lost'] as const;

/** Each stage's colour, so the columns are told apart at a glance: a top edge on the column and a dot by its name. */
export const STAGE_COLOR: Record<(typeof STAGES)[number], { edge: string; dot: string }> = {
  prospecting: { edge: 'border-t-faint-foreground', dot: 'bg-faint-foreground' },
  proposal: { edge: 'border-t-primary', dot: 'bg-primary' },
  negotiation: { edge: 'border-t-warning', dot: 'bg-warning' },
  won: { edge: 'border-t-success', dot: 'bg-success' },
  lost: { edge: 'border-t-destructive', dot: 'bg-destructive' },
};

/**
 * Deals by stage. Drag a card to another column, or use its menu, which works from the keyboard.
 * Each open column also shows its weighted value: every deal counted at its chance of winning.
 */
export function PipelineBoard({ opportunities, onMove, onEdit, onDelete }: {
  opportunities: Opportunity[];
  onMove: (o: Opportunity, stage: string) => void;
  onEdit: (o: Opportunity) => void;
  onDelete?: (o: Opportunity) => void;
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drop = (stage: string) => {
    const o = opportunities.find((x) => x.id === dragged);
    setDragged(null);
    setOver(null);
    if (o && o.stage !== stage) onMove(o, stage);
  };
  return (
    // On a phone one stage fills most of the screen and the next peeks in; swipe between them.
    <div className="snap-x snap-mandatory overflow-x-auto pb-2 max-sm:-mx-4 max-sm:scroll-px-4 max-sm:px-4 sm:snap-none">
      <div className="grid w-max auto-cols-[82vw] grid-flow-col items-start gap-3 sm:w-auto sm:min-w-[60rem] sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-5">
        {STAGES.map((stage) => {
          const cards = opportunities.filter((o) => o.stage === stage);
          return (
            <section
              key={stage}
              aria-label={words(stage)}
              className={cn('min-h-48 snap-start space-y-2 rounded-lg border-t-[3px] bg-secondary/60 p-2', STAGE_COLOR[stage].edge, over === stage && 'ring-2 ring-ring')}
              onDragOver={(e) => { e.preventDefault(); setOver(stage); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
              onDrop={(e) => { e.preventDefault(); drop(stage); }}
            >
              <div className="px-1 py-1">
                <Heading size="card" className="flex items-center gap-2"><span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', STAGE_COLOR[stage].dot)} />{words(stage)} <span className="font-normal text-muted-foreground">{cards.length}</span></Heading>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {money(cards.reduce((n, o) => n + o.amountCents, 0))}
                  {stage !== 'won' && stage !== 'lost' && cards.length > 0 && <> · {money(Math.round(cards.reduce((n, o) => n + (o.amountCents * o.probability) / 100, 0)))} weighted</>}
                </p>
              </div>
              {cards.map((o) => (
                <article
                  key={o.id}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.id); setDragged(o.id); }}
                  onDragEnd={() => { setDragged(null); setOver(null); }}
                  className={cn('cursor-grab space-y-1 rounded-md border border-border bg-card p-3 text-sm shadow-card', dragged === o.id && 'opacity-50')}
                >
                  <div className="flex items-start gap-1">
                    <Link href={`/operations/crm/opportunities/${o.id}`} draggable={false} className="min-w-0 flex-1 break-words font-medium text-foreground hover:underline">{o.name}</Link>
                    <ActionMenu
                      label={`Actions for ${o.name}`}
                      actions={[
                        { label: 'Edit', icon: 'edit', onSelect: () => onEdit(o) },
                        ...STAGES.filter((s) => s !== o.stage).map((s) => ({ label: `Move to ${words(s).toLowerCase()}`, icon: 'arrow_forward', onSelect: () => onMove(o, s) })),
                        { label: 'Remove', icon: 'delete', hidden: !onDelete || o.stage === 'won', onSelect: () => onDelete?.(o) },
                      ]}
                    />
                  </div>
                  <Link href={`/operations/crm/${o.customerId}`} draggable={false} className="block truncate text-muted-foreground hover:underline">{o.customerName}</Link>
                  <p className="font-medium tabular-nums text-foreground">{money(o.amountCents)}</p>
                  <p className="text-xs text-muted-foreground">{o.ownerName}{o.expectedClose ? ` · ${shortDate(o.expectedClose)}` : ''}{stage !== 'won' && stage !== 'lost' ? ` · ${o.probability}%` : ''}</p>
                  {o.stage === 'lost' && o.lostReason && <p className="text-xs text-muted-foreground">Lost: {o.lostReason}</p>}
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
