'use client';

import { useEffect, useState } from 'react';
import katex from 'katex';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from '@company-brain/design-system';

/** Edit an equation as LaTeX, with a live preview. */
export function MathDialog({
  open,
  kind,
  latex,
  onOpenChange,
  onSave,
  onRemove,
}: {
  open: boolean;
  kind: 'inline' | 'block';
  latex: string;
  onOpenChange: (open: boolean) => void;
  onSave: (latex: string) => void;
  onRemove: () => void;
}) {
  const [value, setValue] = useState(latex);
  useEffect(() => {
    if (open) setValue(latex);
  }, [open, latex]);

  let preview = '';
  let invalid = false;
  try {
    preview = katex.renderToString(value || ' ', { throwOnError: true, displayMode: kind === 'block' });
  } catch {
    invalid = true;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === 'block' ? 'Block equation' : 'Inline equation'}</DialogTitle>
          <DialogDescription>Write it in LaTeX, for example E = mc^2 or \frac{'{a}{b}'}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="equation-latex">LaTeX</Label>
            <Textarea
              id="equation-latex"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={3}
              className="font-mono"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !invalid) onSave(value);
              }}
            />
          </div>
          <div aria-live="polite" className="min-h-12 overflow-x-auto rounded-lg border border-border bg-secondary p-3">
            {invalid ? (
              <p className="text-sm text-destructive">That isn't valid LaTeX yet.</p>
            ) : (
              <div data-testid="equation-preview" dangerouslySetInnerHTML={{ __html: preview }} />
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" className="mr-auto text-destructive" onClick={onRemove}>
            Remove
          </Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={invalid || !value.trim()} onClick={() => onSave(value)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
