'use client';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@company-brain/design-system';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Task lists',
    keys: [['C', 'New task'], ['/', 'Search the tasks'], ['J / K', 'Next or previous task'], ['Enter', 'Open the task'], ['X', 'Select the task'], ['?', 'Show these shortcuts']],
  },
  {
    title: 'A task’s page',
    keys: [
      ['S', 'Change the status'], ['A', 'Change who it’s assigned to'], ['P', 'Change the priority'], ['L', 'Change the labels'],
      ['E', 'Edit the description'], ['M', 'Write a comment'], ['J / K', 'Next or previous task'], ['Esc', 'Back to the list'], ['⌘. or Ctrl+.', 'Copy the link'],
    ],
  },
  { title: 'While writing', keys: [['⌘Enter or Ctrl+Enter', 'Save or send'], ['@', 'Mention someone'], ['Esc', 'Stop editing']] },
];

/** Every keyboard shortcut for tasks. Shortcuts never fire while you type. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>They work whenever you aren’t typing.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5 py-2">
          {GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3 className="mb-2 text-xs font-semibold text-muted-foreground uppercase">{g.title}</h3>
              <dl className="space-y-1.5">
                {g.keys.map(([k, what]) => (
                  <div key={k + what} className="flex items-center justify-between gap-4 text-sm">
                    <dt className="text-body">{what}</dt>
                    <dd><kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">{k}</kbd></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
