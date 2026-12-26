'use client';

import type { Editor } from '@tiptap/core';
import { BubbleMenu } from '@tiptap/react/menus';
import { Icon, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

/** A small bar above a table while the cursor is in it: rows, columns, header row, delete. Editors only. */
export function TableBar({ editor }: { editor: Editor }) {
  const run = (fn: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => fn(editor.chain().focus()).run();
  const tools: [string, string, () => void][] = [
    ['Add row above', 'keyboard_arrow_up', run((c) => c.addRowBefore())],
    ['Add row below', 'keyboard_arrow_down', run((c) => c.addRowAfter())],
    ['Add column left', 'keyboard_arrow_left', run((c) => c.addColumnBefore())],
    ['Add column right', 'keyboard_arrow_right', run((c) => c.addColumnAfter())],
    ['Delete row', 'table_rows', run((c) => c.deleteRow())],
    ['Delete column', 'view_column', run((c) => c.deleteColumn())],
    ['Header row on or off', 'title', run((c) => c.toggleHeaderRow())],
    ['Delete table', 'delete', run((c) => c.deleteTable())],
  ];
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableBar"
      options={{ placement: 'top-start', offset: 8, flip: true }}
      shouldShow={({ editor: e, from, to }) => from === to && e.isEditable && e.isActive('table')}
      getReferencedVirtualElement={() => {
        const { $from } = editor.state.selection;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'table') {
            const dom = editor.view.nodeDOM($from.before(d)) as HTMLElement | null;
            if (dom) return { getBoundingClientRect: () => dom.getBoundingClientRect() };
          }
        }
        return null;
      }}
    >
      <div role="toolbar" aria-label="Table" className="flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-overlay">
        {tools.map(([name, icon, onClick]) => (
          <Tooltip key={name}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={onClick}
                className="flex size-7 items-center justify-center rounded-md text-body hover:bg-secondary hover:text-foreground"
              >
                <Icon name={icon} size={18} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{name}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </BubbleMenu>
  );
}
