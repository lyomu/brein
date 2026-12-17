import * as React from 'react';

import { Badge, type BadgeVariant } from '../ui/badge';

/**
 * Statuses are data, not code (blueprint principle "configurable, not
 * custom-coded"). Each workflow passes its own status list; the chip only
 * knows how to draw a status, not which statuses exist.
 */
export type StatusTone = Exclude<BadgeVariant, 'outline'>;

export interface StatusDefinition {
  /** Stable key stored on the record, e.g. `in_review`. */
  key: string;
  /** Label shown to people, e.g. `In review`. */
  label: string;
  tone: StatusTone;
}

export interface StatusChipProps {
  status: string;
  /** The workflow's statuses. Unknown statuses render neutral, using the key as label. */
  statuses?: readonly StatusDefinition[];
  className?: string;
}

export function StatusChip({ status, statuses = [], className }: StatusChipProps) {
  const def = statuses.find((s) => s.key === status);
  return (
    <Badge variant={def?.tone ?? 'neutral'} dot className={className}>
      {def?.label ?? status}
    </Badge>
  );
}
