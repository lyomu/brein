import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/core';
import { TooltipProvider } from '@company-brain/design-system';
import type { SuggestionProps } from '@tiptap/suggestion';
import { useRef } from 'react';

import { ALL_BLOCKS, applyBlock, blockKindOf, insertColumns, insertPageLink } from '@/lib/wiki/blocks';
import { wikiExtensions } from '@/lib/wiki/extensions';
import { BubbleToolbar, normaliseLink } from '@/components/wiki/bubble-toolbar';
import { filterSlashItems, SlashMenu, type EditorActions, type SlashItem } from '@/components/wiki/slash-menu';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const make = (content: JSONContent[]) => new Editor({ extensions: wikiExtensions(), content: { type: 'doc', content } });
const kinds = (e: Editor) => (e.getJSON().content ?? []).map((n) => n.type);

describe('turning a line into another block', () => {
  it.each([
    ['h1', 'heading'],
    ['h4', 'heading'],
    ['bullet', 'bulletList'],
    ['numbered', 'orderedList'],
    ['todo', 'taskList'],
    ['quote', 'blockquote'],
    ['code', 'codeBlock'],
    ['callout', 'callout'],
    ['toggle', 'details'],
    ['toggle-h2', 'details'],
  ] as const)('%s makes a %s and keeps the text', (kind, node) => {
    const e = make([p('Hello')]);
    e.commands.setTextSelection(2);
    applyBlock(e, kind);
    expect(kinds(e)[0]).toBe(node);
    expect(JSON.stringify(e.getJSON())).toContain('Hello');
    e.destroy();
  });

  it('reports which block the cursor is in, and goes back to text', () => {
    const e = make([p('Hello')]);
    e.commands.setTextSelection(2);
    expect(blockKindOf(e)).toBe('text');
    applyBlock(e, 'h3');
    expect(blockKindOf(e)).toBe('h3');
    applyBlock(e, 'todo');
    expect(blockKindOf(e)).toBe('todo');
    applyBlock(e, 'text');
    expect(blockKindOf(e)).toBe('text');
    // The editor keeps an empty line after the last block, so there is always somewhere to type.
    expect(kinds(e)[0]).toBe('paragraph');
    expect(JSON.stringify(e.getJSON())).toContain('Hello');
    e.destroy();
  });

  it('makes a toggle heading whose level shows in the summary', () => {
    const e = make([p('Section')]);
    e.commands.setTextSelection(2);
    applyBlock(e, 'toggle-h3');
    expect(blockKindOf(e)).toBe('toggle-h3');
    expect(e.getHTML()).toContain('data-level="3"');
    e.destroy();
  });

  it('removes the typed "/command" before inserting', () => {
    const e = make([p('/head')]);
    applyBlock(e, 'h2', { from: 1, to: 6 });
    expect(JSON.stringify(e.getJSON())).not.toContain('/head');
    expect(kinds(e)[0]).toBe('heading');
    e.destroy();
  });

  it('offers every block type from both menus', () => {
    expect(ALL_BLOCKS.map((b) => b.label)).toEqual(
      expect.arrayContaining(['Text', 'Heading 1', 'Heading 4', 'To-do list', 'Toggle list', 'Toggle heading 4', 'Callout', 'Quote', 'Code']),
    );
  });
});

describe('inserting layout and links', () => {
  it.each([2, 3, 4] as const)('adds %i empty columns', (n) => {
    const e = make([p('')]);
    insertColumns(e, n);
    const columns = (e.getJSON().content ?? []).find((c) => c.type === 'columns');
    expect(columns?.content).toHaveLength(n);
    e.destroy();
  });

  it('adds a link to another page on its own line', () => {
    const e = make([p('')]);
    insertPageLink(e, { id: 'page-9', title: 'Handbook' });
    expect(e.getHTML()).toContain('/knowledge/wiki/page-9');
    expect(kinds(e)).toContain('pageLink');
    e.destroy();
  });
});

describe('the "/" menu', () => {
  it('filters by name and by keyword', () => {
    expect(filterSlashItems('head').map((i) => i.label)).toEqual(expect.arrayContaining(['Heading 1', 'Toggle heading 1']));
    expect(filterSlashItems('checkbox').map((i) => i.label)).toEqual(['To-do list']);
    expect(filterSlashItems('math').map((i) => i.label)).toEqual(['Block equation', 'Inline equation']);
    expect(filterSlashItems('zzzz')).toEqual([]);
    expect(filterSlashItems('').length).toBeGreaterThan(20);
  });

  it('lists every block people asked for', () => {
    const labels = filterSlashItems('').map((i) => i.label);
    for (const wanted of ['Text', 'Heading 1', 'Heading 4', 'Page', 'Link to page…', 'Bulleted list', 'Numbered list', 'To-do list', 'Toggle list', 'Code', 'Quote', 'Callout', 'Block equation', 'Toggle heading 1', 'Toggle heading 4', '2 columns', '3 columns', '4 columns']) {
      expect(labels).toContain(wanted);
    }
  });

  function Harness({ items, command }: { items: SlashItem[]; command: (i: SlashItem) => void }) {
    const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
    const props = {
      items,
      query: 'head',
      command,
      clientRect: () => new DOMRect(40, 40, 0, 20),
    } as unknown as SuggestionProps<SlashItem, SlashItem>;
    return (
      <>
        <SlashMenu props={props} keyHandler={keys} />
        <button onClick={() => keys.current(new KeyboardEvent('keydown', { key: 'ArrowDown' }))}>down</button>
        <button onClick={() => keys.current(new KeyboardEvent('keydown', { key: 'Enter' }))}>enter</button>
      </>
    );
  }

  it('shows a listbox, picks with the keyboard and with the mouse', () => {
    const command = vi.fn();
    const items = filterSlashItems('head');
    render(<Harness items={items} command={command} />);
    const list = screen.getByRole('listbox', { name: 'Insert a block' });
    const options = within(list).getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('down'));
    expect(within(list).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('enter'));
    expect(command).toHaveBeenLastCalledWith(items[1]);
    fireEvent.click(options[0]!);
    expect(command).toHaveBeenLastCalledWith(items[0]);
  });

  it('shows nothing when no block matches', () => {
    render(<Harness items={[]} command={vi.fn()} />);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('the selection toolbar', () => {
  const actions: EditorActions = {
    createSubpage: async () => null,
    pickPage: async () => null,
    pickProject: async () => null,
    editMath: vi.fn(),
    comment: vi.fn(),
  };

  function setup(content: JSONContent[], opts: { canEdit?: boolean; canComment?: boolean } = {}) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const editor = new Editor({ element: host, extensions: wikiExtensions(), content: { type: 'doc', content } });
    render(
      <TooltipProvider>
        <BubbleToolbar
          editor={editor}
          actions={actions}
          canEdit={opts.canEdit ?? true}
          canComment={opts.canComment ?? true}
          updateDelay={0}
        />
      </TooltipProvider>,
    );
    return editor;
  }
  /** Selects the first word and waits for the toolbar to float over it. */
  async function select(e: Editor) {
    e.view.dom.focus();
    act(() => void e.commands.setTextSelection({ from: 1, to: 6 }));
    return screen.findByRole('toolbar', { name: 'Formatting' });
  }
  let bar: HTMLElement;
  const press = (name: string) => fireEvent.click(within(bar).getByRole('button', { name }));

  it('formats the selected text', async () => {
    const e = setup([p('Hello world')]);
    bar = await select(e);
    press('Bold');
    press('Underline');
    press('Strikethrough');
    const marks = JSON.stringify(e.getJSON());
    for (const m of ['bold', 'underline', 'strike']) expect(marks).toContain(`"${m}"`);
    press('Bold');
    expect(JSON.stringify(e.getJSON())).not.toContain('"bold"');
    press('Clear formatting');
    expect(JSON.stringify(e.getJSON())).not.toContain('"underline"');
    e.destroy();
  });

  it('turns the line into another block from the switcher', async () => {
    const e = setup([p('Hello world')]);
    bar = await select(e);
    fireEvent.click(within(bar).getAllByRole('button')[0]!); // the block-type switcher comes first
    fireEvent.click(within(bar).getByRole('option', { name: /Heading 2/ }));
    expect(blockKindOf(e)).toBe('h2');
    e.destroy();
  });

  it('colours text and highlights it, and can clear both', async () => {
    const e = setup([p('Hello world')]);
    bar = await select(e);
    fireEvent.click(within(bar).getByRole('button', { name: 'Text colour and highlight' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'Red text' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'Blue highlight' }));
    expect(e.getHTML()).toContain('color: var(--wiki-red)');
    expect(e.getHTML()).toContain('background-color: var(--wiki-blue-bg)');
    fireEvent.click(within(bar).getByRole('button', { name: 'Default text' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'No highlight' }));
    expect(e.getHTML()).not.toContain('var(--wiki-');
    e.destroy();
  });

  it('adds a link, and refuses unsafe ones', async () => {
    const e = setup([p('Hello world')]);
    bar = await select(e);
    press('Link');
    const field = within(bar).getByLabelText('Link address');
    fireEvent.change(field, { target: { value: 'example.com/docs' } });
    fireEvent.click(within(bar).getByRole('button', { name: 'Apply' }));
    expect(e.getHTML()).toContain('href="https://example.com/docs"');
    expect(normaliseLink('javascript:alert(1)')).toBeNull();
    expect(normaliseLink('  ')).toBeNull();
    expect(normaliseLink('/knowledge/wiki/x')).toBe('/knowledge/wiki/x');
    expect(normaliseLink('mailto:a@b.co')).toBe('mailto:a@b.co');
    e.destroy();
  });

  it('opens comments on the selection', async () => {
    const e = setup([p('Hello world')]);
    bar = await select(e);
    press('Comment');
    expect(actions.comment).toHaveBeenCalled();
    e.destroy();
  });

  it('gives people who can only comment just the Comment button', async () => {
    const e = setup([p('Hello world')], { canEdit: false, canComment: true });
    bar = await select(e);
    expect(within(bar).queryByRole('button', { name: 'Bold' })).not.toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /Comment/ })).toBeInTheDocument();
    e.destroy();
  });
});
