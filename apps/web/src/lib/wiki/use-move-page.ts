'use client';

import { toast } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';

import type { MovePlan } from './tree-move';

/** Moves a page where a drag put it, then refreshes whatever shows the tree. */
export function useMovePage(reload: () => Promise<unknown> | void) {
  return async function move(id: string, plan: MovePlan) {
    try {
      await unwrap(
        client.POST('/api/v1/wiki/pages/{id}/move', {
          params: { path: { id } },
          body: { parentId: plan.parentId, position: plan.position ?? null },
        }),
      );
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
      await reload();
    }
  };
}
