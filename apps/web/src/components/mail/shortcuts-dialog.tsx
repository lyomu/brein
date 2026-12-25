'use client';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@company-brain/design-system';

export const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ['c'], what: 'Write a new message' },
  { keys: ['/'], what: 'Search mail' },
  { keys: ['j', 'k'], what: 'Next or previous conversation' },
  { keys: ['Enter'], what: 'Open the conversation' },
  { keys: ['u'], what: 'Back to the list' },
  { keys: ['x'], what: 'Select the conversation' },
  { keys: ['r'], what: 'Reply' },
  { keys: ['a'], what: 'Reply all' },
  { keys: ['f'], what: 'Forward' },
  { keys: ['e'], what: 'Archive' },
  { keys: ['#'], what: 'Delete' },
  { keys: ['s'], what: 'Star or remove the star' },
  { keys: ['Shift', 'i'], what: 'Mark as read' },
  { keys: ['Shift', 'u'], what: 'Mark as unread' },
  { keys: ['Ctrl', 'Enter'], what: 'Send, while writing' },
  { keys: ['?'], what: 'Show these shortcuts' },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>They work in Mail whenever you are not typing.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-sm">
          {SHORTCUTS.map((s) => (
            <div key={s.what} className="contents">
              <dt className="flex gap-1">
                {s.keys.map((k) => <kbd key={k} className="min-w-6 rounded border border-border bg-secondary px-1.5 py-0.5 text-center font-mono text-xs text-foreground">{k}</kbd>)}
              </dt>
              <dd className="text-body">{s.what}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
