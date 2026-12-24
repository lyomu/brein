'use client';

import Link from 'next/link';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Heading, Icon, List } from '@company-brain/design-system';

import { can, useMe } from '@/lib/session';

const GUIDE = [
  { href: '/work/inbox', icon: 'inbox', title: 'See what needs you', text: 'Your Inbox gathers tasks, decisions and mentions.' },
  { href: '/work/projects', icon: 'deployed_code', title: 'Plan work', text: 'Projects hold tasks, milestones, risks and reports.' },
  { href: '/knowledge/wiki', icon: 'menu_book', title: 'Write things down', text: 'Wiki pages can be edited together and linked to projects.' },
  { href: '/ai', icon: 'auto_awesome', title: 'Ask a question', text: 'Company AI answers from what you can open, with sources.' },
  { href: '/account/profile', icon: 'person', title: 'Set up your account', text: 'Your profile, password and notifications.' },
];

const KEYS = [
  { keys: ['Ctrl', 'K'], does: 'Search, create or go to a page' },
  { keys: ['Ctrl', '/'], does: 'Open this help' },
  { keys: ['/'], does: 'Add a block, while writing a wiki page' },
  { keys: ['Esc'], does: 'Close a dialog or menu' },
];

/** Help: where to start, and the keyboard shortcuts that exist. */
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const guide = can(me, 'members.invite')
    ? [...GUIDE, { href: '/admin/members', icon: 'group_add', title: 'Bring in your team', text: 'Invite people and choose what they can do.' }]
    : GUIDE;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Help</DialogTitle>
          <DialogDescription>Where to start, and shortcuts to save time.</DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          <section className="space-y-2">
            <Heading as="h3" size="card">Where to start</Heading>
            <List>
              {guide.map((g) => (
                <li key={g.href}>
                  <Link href={g.href} onClick={onClose} className="flex items-center gap-3 px-4 py-2.5 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <Icon name={g.icon} size={18} className="text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block text-foreground">{g.title}</span>
                      <span className="block text-xs text-muted-foreground">{g.text}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </List>
          </section>
          <section className="space-y-2">
            <Heading as="h3" size="card">Keyboard shortcuts</Heading>
            <dl className="space-y-2 text-sm">
              {KEYS.map((k) => (
                <div key={k.does} className="flex items-center justify-between gap-4">
                  <dt className="text-foreground">{k.does}</dt>
                  <dd className="m-0 flex shrink-0 gap-1">
                    {k.keys.map((key) => <kbd key={key} className="rounded border border-border bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground">{key}</kbd>)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">On a Mac, use ⌘ instead of Ctrl.</p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
