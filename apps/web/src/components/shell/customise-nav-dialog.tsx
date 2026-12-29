'use client';

import { useState } from 'react';
import {
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
} from '@company-brain/design-system';

import { showsArea, useMyAi } from '@/lib/ai-controls';
import { ordered, type NavChoice } from '@/lib/nav-choice';

import { navGroups, type NavItem } from './nav';
import { useFixedAreas, useNavChoice } from './nav-choice';

/**
 * “Customise navigation” (B3-7): show, hide and reorder the areas. Drag a row, or use its Move up and
 * Move down buttons from the keyboard. Areas stay in their own group. Saved to the account.
 */
export function CustomiseNavDialog({ onClose, onSave, onReset }: {
  onClose: () => void;
  onSave: (c: NavChoice) => Promise<void>;
  onReset: () => Promise<void>;
}) {
  const { choice } = useNavChoice();
  const fixed = useFixedAreas();
  const ai = useMyAi();
  const [groups, setGroups] = useState(() =>
    navGroups.map((g) => ({ label: g.label, items: ordered(g.items.filter((i) => showsArea(ai, i.id)), choice.order) })).filter((g) => g.items.length > 0),
  );
  const [hidden, setHidden] = useState(() => new Set(choice.hidden));
  const [dragging, setDragging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');

  function move(gi: number, from: number, to: number) {
    const g = groups[gi];
    if (!g || to < 0 || to >= g.items.length) return;
    const items = [...g.items];
    const [it] = items.splice(from, 1);
    items.splice(to, 0, it!);
    setGroups(groups.map((x, n) => (n === gi ? { ...x, items } : x)));
    setSaid(`${it!.label} moved to position ${to + 1} of ${items.length}.`);
  }

  function toggle(item: NavItem, show: boolean) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (show) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const draft = (): NavChoice => ({
    order: groups.flatMap((g) => g.items.map((i) => i.id)),
    hidden: [...hidden].filter((id) => !fixed.has(id)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Customise navigation</DialogTitle>
          <DialogDescription>
            Choose which areas show and in what order. Hidden areas move to More, and still open from search or a link. Saved to your account for this company.
          </DialogDescription>
        </DialogHeader>
        <p aria-live="polite" className="sr-only">{said}</p>
        <div className="space-y-4">
          {groups.map((g, gi) => (
            <section key={gi} aria-label={g.label ?? (gi === 0 ? 'Areas' : 'Administration')}>
              {g.label && <p className="mb-1 text-xs font-medium text-muted-foreground">{g.label}</p>}
              <ul className="divide-y divide-border rounded-lg border border-border">
                {g.items.map((item, n) => {
                  const isFixed = fixed.has(item.id);
                  const shown = isFixed || !hidden.has(item.id);
                  return (
                    <li
                      key={item.id}
                      draggable
                      onDragStart={(e) => {
                        setDragging(item.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        const from = g.items.findIndex((i) => i.id === dragging);
                        if (from < 0) return;
                        e.preventDefault();
                        if (from !== n) move(gi, from, n);
                      }}
                      onDragEnd={() => setDragging(null)}
                      className={cn('flex items-center gap-3 bg-card px-3 py-2 text-sm', dragging === item.id && 'opacity-60')}
                    >
                      <Icon name="drag_indicator" size={18} className="cursor-grab text-muted-foreground" />
                      <Checkbox
                        id={`nav-show-${item.id}`}
                        checked={shown}
                        disabled={isFixed}
                        onCheckedChange={(v) => toggle(item, v === true)}
                        aria-describedby={isFixed ? `nav-fixed-${item.id}` : undefined}
                      />
                      <Icon name={item.icon} size={18} className="text-muted-foreground" />
                      <label htmlFor={`nav-show-${item.id}`} className={cn('min-w-0 flex-1 truncate', shown ? 'text-foreground' : 'text-muted-foreground')}>
                        {item.label}
                      </label>
                      {isFixed && <span id={`nav-fixed-${item.id}`} className="text-xs text-muted-foreground">Always shown</span>}
                      <Button variant="ghost" size="icon-sm" aria-label={`Move ${item.label} up`} disabled={n === 0} onClick={() => move(gi, n, n - 1)}>
                        <Icon name="arrow_upward" size={16} />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Move ${item.label} down`} disabled={n === g.items.length - 1} onClick={() => move(gi, n, n + 1)}>
                        <Icon name="arrow_downward" size={16} />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" disabled={busy} onClick={() => void run(onReset)}>Reset to default</Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button loading={busy} onClick={() => void run(() => onSave(draft()))}>Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
