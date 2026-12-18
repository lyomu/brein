import type { WikiPageNode } from '@/lib/api';

/** Where on a row a dragged page was dropped: above it, below it, or onto it (becomes its subpage). */
export type DropZone = 'before' | 'after' | 'inside';

export type MovePlan = { parentId: string | null; position?: number };

/** Pages under `parentId`, in the order the tree shows them. */
export function siblings(pages: WikiPageNode[], parentId: string | null): WikiPageNode[] {
  return pages.filter((p) => (p.parentId ?? null) === parentId).sort((a, b) => a.position - b.position);
}

/** True when `id` is `ancestorId` or sits anywhere below it. */
export function isWithin(pages: WikiPageNode[], id: string, ancestorId: string): boolean {
  const byId = new Map(pages.map((p) => [p.id, p]));
  for (let at = byId.get(id); at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    if (at.id === ancestorId) return true;
  }
  return false;
}

/**
 * Works out the move for dropping `dragId` on `targetId`, or null when it would do nothing or is not allowed
 * (a page can't go inside itself or its own subpages). Positions sit halfway between neighbours, so a
 * reorder changes one row.
 */
export function planMove(pages: WikiPageNode[], dragId: string, targetId: string, zone: DropZone): MovePlan | null {
  if (dragId === targetId || isWithin(pages, targetId, dragId)) return null;
  const target = pages.find((p) => p.id === targetId);
  if (!target) return null;

  if (zone === 'inside') {
    const last = siblings(pages, target.id).filter((p) => p.id !== dragId).at(-1);
    return { parentId: target.id, position: last ? last.position + 1 : 1 };
  }

  const parentId = target.parentId ?? null;
  const row = siblings(pages, parentId).filter((p) => p.id !== dragId);
  const at = row.findIndex((p) => p.id === targetId);
  const before = zone === 'before' ? row[at - 1] : target;
  const after = zone === 'before' ? target : row[at + 1];
  const position =
    before && after ? (before.position + after.position) / 2 : after ? after.position - 1 : (before?.position ?? 0) + 1;

  const drag = pages.find((p) => p.id === dragId);
  if (drag && (drag.parentId ?? null) === parentId && drag.position === position) return null;
  return { parentId, position };
}
