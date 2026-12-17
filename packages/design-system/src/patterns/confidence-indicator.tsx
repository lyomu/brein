import * as React from 'react';

import { Badge } from '../ui/badge';

const levels = {
  high: { label: 'High confidence', variant: 'success' },
  medium: { label: 'Medium confidence', variant: 'warning' },
  low: { label: 'Low confidence', variant: 'danger' },
} as const;

export interface ConfidenceIndicatorProps {
  level: keyof typeof levels;
  className?: string;
}

/** How sure the AI is of an answer. The label, not the colour, carries the meaning. */
export function ConfidenceIndicator({ level, className }: ConfidenceIndicatorProps) {
  const c = levels[level];
  return (
    <Badge variant={c.variant} dot className={className}>
      {c.label}
    </Badge>
  );
}
