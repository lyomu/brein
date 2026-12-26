'use client';

import { SKILLS, type WikiAiSkill } from '@/lib/wiki/ai';
import { useRef, useState } from 'react';
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
} from '@company-brain/design-system';

import type { WikiPage } from '@/lib/api';
import type { Appearance, WikiFont } from '@/lib/wiki/appearance';
import type { ExportFormat } from '@/lib/wiki/export';
import { IMPORT_ACCEPT } from '@/lib/wiki/import';

export type NotifyMode = 'comments' | 'all' | 'none';

export type PageMenuHandlers = {
  copyLink: () => void;
  copyContents: () => void;
  duplicate: () => void;
  move: () => void;
  history: () => void;
  analytics: () => void;
  notify: (mode: NotifyMode) => void;
  lock: (locked: boolean) => void;
  trash: () => void;
  exportAs: (format: ExportFormat) => void;
  importFile: (file: File) => void;
  appearance: (patch: Partial<Appearance>) => void;
  /** Runs an AI skill on the whole page; when absent the menu has no AI entry. */
  ai?: (skill: WikiAiSkill) => void;
  /** Publishes a draft (false) or moves a published page back to drafts (true); only its creator may. Absent hides the entry. */
  setDraft?: (draft: boolean) => void;
  /** Keeps this page on this device so it opens without a connection; absent hides the switch. */
  availableOffline?: boolean;
  setAvailableOffline?: (on: boolean) => void;
};

export type PageMenuFlags = {
  /** Can change the page (an editor of a page that isn't locked or deleted). */
  canEdit: boolean;
  /** Can lock or unlock (an editor of a page that isn't deleted). */
  canLock: boolean;
  /** Members can make copies; guests can't create pages. */
  canDuplicate: boolean;
};

type Item = {
  id: string;
  label: string;
  icon: string;
  keywords?: string;
  hint?: string;
  danger?: boolean;
  /** A switch on the right. */
  checked?: boolean;
  /** A check mark on the right (the chosen option). */
  selected?: boolean;
  /** Opens a sub-view instead of acting. */
  view?: 'appearance' | 'notify' | 'more' | 'ai';
  run?: () => void;
  /** Keep the menu open after choosing (switches and options). */
  stay?: boolean;
};

const NOTIFY_LABEL: Record<NotifyMode, string> = { comments: 'Comments', all: 'All changes', none: 'Nothing' };
const FONTS: { value: WikiFont; label: string; icon: string }[] = [
  { value: 'default', label: 'Default', icon: 'text_fields' },
  { value: 'serif', label: 'Serif', icon: 'match_case' },
  { value: 'mono', label: 'Mono', icon: 'code' },
];

/**
 * The ••• menu: a searchable list of page actions, with sub-views for appearance, notifications
 * and export/import. Search looks through every action, including the ones in sub-views.
 */
export function PageMenu({
  page,
  flags,
  appearance,
  handlers,
}: {
  page: WikiPage;
  flags: PageMenuFlags;
  appearance: Appearance;
  handlers: PageMenuHandlers;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'main' | 'appearance' | 'notify' | 'more' | 'ai'>('main');
  const [query, setQuery] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const mode = page.notifyMode as NotifyMode;

  const close = () => {
    setOpen(false);
    setView('main');
    setQuery('');
  };
  const main: Item[][] = [
    [
      { id: 'copy-link', label: 'Copy link', icon: 'link', keywords: 'url share address', run: handlers.copyLink },
      { id: 'copy-contents', label: 'Copy page contents', icon: 'content_paste', keywords: 'markdown text', run: handlers.copyContents },
      ...(flags.canDuplicate
        ? [{ id: 'duplicate', label: 'Duplicate', icon: 'content_copy', keywords: 'copy clone', run: handlers.duplicate }]
        : []),
      ...(flags.canEdit ? [{ id: 'move', label: 'Move to', icon: 'drive_file_move', keywords: 'relocate parent', run: handlers.move }] : []),
      { id: 'history', label: 'Version history', icon: 'history', keywords: 'restore earlier versions', run: handlers.history },
      ...(flags.canLock
        ? [{ id: 'analytics', label: 'Updates & analytics', icon: 'monitoring', keywords: 'views viewers editors who', run: handlers.analytics }]
        : []),
    ],
    ...(handlers.ai
      ? [[{ id: 'ai', label: 'Use with AI', icon: 'auto_awesome', keywords: 'summarise summary action items proofread ask assistant', view: 'ai' as const }]]
      : []),
    ...(handlers.setAvailableOffline
      ? [[{ id: 'offline', label: 'Available offline', icon: 'cloud_off', keywords: 'save device download', checked: !!handlers.availableOffline, stay: true, run: () => handlers.setAvailableOffline?.(!handlers.availableOffline) }]]
      : []),
    [{ id: 'appearance', label: 'Appearance & layout', icon: 'text_format', keywords: 'font small text full width', view: 'appearance' }],
    [
      { id: 'notify', label: 'Notify me', icon: 'notifications', keywords: 'follow comments changes', hint: NOTIFY_LABEL[mode], view: 'notify' },
      ...(flags.canLock
        ? [
            {
              id: 'lock',
              label: 'Lock page',
              icon: page.locked ? 'lock' : 'lock_open',
              keywords: 'read only protect freeze unlock',
              checked: page.locked,
              stay: true,
              run: () => handlers.lock(!page.locked),
            },
          ]
        : []),
      ...(flags.canEdit && handlers.setDraft
        ? [
            {
              id: 'draft',
              label: page.draft ? 'Publish' : 'Move back to drafts',
              icon: page.draft ? 'publish' : 'edit_note',
              keywords: 'publish draft unpublish share visible',
              run: () => handlers.setDraft?.(!page.draft),
            },
          ]
        : []),
      ...(flags.canEdit
        ? [{ id: 'trash', label: 'Move to Trash', icon: 'delete', keywords: 'delete remove', danger: true, run: handlers.trash }]
        : []),
    ],
    [{ id: 'more', label: 'More', icon: 'more_horiz', keywords: 'export import', view: 'more' }],
  ];

  const exports: Item[] = (
    [
      ['markdown', 'Export as Markdown', 'article'],
      ['html', 'Export as HTML', 'html'],
      ['pdf', 'Export as PDF', 'picture_as_pdf'],
      ['docx', 'Export as Word (.docx)', 'description'],
      ['print', 'Print', 'print'],
    ] as const
  ).map(([format, label, icon]) => ({
    id: `export-${format}`,
    label,
    icon,
    keywords: format === 'print' ? 'paper printer' : 'download save file document',
    run: () => handlers.exportAs(format),
  }));
  const imports: Item[] = flags.canEdit
    ? [{ id: 'import', label: 'Import a file…', icon: 'upload_file', keywords: 'markdown html word docx upload', run: () => fileInput.current?.click() }]
    : [];

  const appearanceItems: Item[] = [
    ...FONTS.map((f) => ({
      id: `font-${f.value}`,
      label: `Font: ${f.label}`,
      icon: f.icon,
      selected: appearance.font === f.value,
      stay: true,
      run: () => handlers.appearance({ font: f.value }),
    })),
    { id: 'small', label: 'Small text', icon: 'text_decrease', checked: appearance.small, stay: true, run: () => handlers.appearance({ small: !appearance.small }) },
    { id: 'wide', label: 'Full width', icon: 'width_full', checked: appearance.wide, stay: true, run: () => handlers.appearance({ wide: !appearance.wide }) },
  ];
  const notifyItems: Item[] = (['comments', 'all', 'none'] as const).map((m) => ({
    id: `notify-${m}`,
    label: { comments: 'Comments only', all: 'All changes', none: 'Nothing' }[m],
    icon: { comments: 'chat_bubble', all: 'notifications_active', none: 'notifications_off' }[m],
    selected: mode === m,
    stay: true,
    run: () => handlers.notify(m),
  }));

  const aiItems: Item[] = (['summarise', 'actions', 'proofread', 'ask'] as const)
    .filter((k) => !SKILLS[k].changes || flags.canEdit)
    .map((k) => ({
      id: `ai-${k}`,
      label: k === 'proofread' ? 'Proofread page' : SKILLS[k].label,
      icon: { summarise: 'summarize', actions: 'checklist', proofread: 'spellcheck', ask: 'forum' }[k],
      keywords: 'ai',
      run: () => handlers.ai?.(k),
    }));

  const searching = query.trim().length > 0;
  // While searching, look through everything, including actions that live in sub-views.
  const flat: Item[] = [...main.flat().filter((i) => !i.view), ...exports, ...imports, ...appearanceItems, ...notifyItems, ...(handlers.ai ? aiItems : [])];

  function row(item: Item) {
    return (
      <CommandItem
        key={item.id}
        value={`${item.label} ${item.keywords ?? ''}`}
        aria-checked={item.checked ?? item.selected}
        onSelect={() => {
          if (item.view) {
            setView(item.view);
            setQuery('');
            return;
          }
          item.run?.();
          if (!item.stay) close();
        }}
        className={item.danger ? 'text-destructive' : undefined}
      >
        <Icon name={item.icon} size={18} className={item.danger ? undefined : 'text-muted-foreground'} />
        <span className="flex-1 truncate">{item.label}</span>
        {item.hint && <span className="text-muted-foreground">{item.hint}</span>}
        {item.checked !== undefined && <SwitchLook on={item.checked} />}
        {item.selected && <Icon name="check" size={16} />}
        {item.view && <Icon name="chevron_right" size={16} className="text-muted-foreground" />}
      </CommandItem>
    );
  }

  const subView = (title: string, items: Item[]) => (
    <Command label={title} shouldFilter={false}>
      <button
        type="button"
        onClick={() => setView('main')}
        className="flex h-9 w-full items-center gap-1.5 border-b border-border px-2 text-left text-sm font-semibold text-foreground hover:bg-secondary"
      >
        <Icon name="chevron_left" size={18} /> {title}
      </button>
      <CommandList className="p-1">{items.map(row)}</CommandList>
    </Command>
  );

  return (
    <>
      <Popover open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="More page actions">
            <Icon name="more_horiz" size={18} />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 p-0" aria-label="Page actions">
          {view === 'appearance' && subView('Appearance & layout', appearanceItems)}
          {view === 'notify' && subView('Notify me', notifyItems)}
          {view === 'ai' && subView('Use with AI', aiItems)}
          {view === 'more' && subView('More', [...exports, ...imports])}
          {view === 'main' && (
            <Command label="Page actions" shouldFilter={searching}>
              <CommandInput placeholder="Search actions…" value={query} onValueChange={setQuery} />
              <CommandList className="p-1">
                <CommandEmpty>No actions match.</CommandEmpty>
                {searching
                  ? flat.map(row)
                  : main.map((group, i) => (
                      <div key={i} role="presentation" className={i > 0 ? 'mt-1 border-t border-border pt-1' : undefined}>
                        <CommandGroup>{group.map(row)}</CommandGroup>
                      </div>
                    ))}
              </CommandList>
              <div className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                <p className="font-semibold">Last edited</p>
                <p className="truncate">
                  {page.updatedBy ?? page.createdBy} ·{' '}
                  {new Date(page.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      <input
        ref={fileInput}
        type="file"
        accept={IMPORT_ACCEPT}
        hidden
        aria-label="Choose a file to import"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) handlers.importFile(file);
        }}
      />
    </>
  );
}

/** A switch's look, for an option that is itself the control (a real switch can't sit inside an option). */
function SwitchLook({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-primary' : 'bg-border')}
    >
      <span className={cn('size-3 rounded-full bg-background shadow transition-transform', on && 'translate-x-3')} />
    </span>
  );
}
