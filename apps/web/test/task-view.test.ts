import { Editor, type JSONContent } from '@tiptap/core';

import { filterSlashItems } from '@/components/wiki/slash-menu';
import { wikiExtensions } from '@/lib/wiki/extensions';

const tasks = [
  { id: 't1', key: 'ENG-1', title: 'Write the brief', statusKind: 'started', statusName: 'In progress', assigneeName: 'Priya Raman', dueDate: '2031-03-04' },
  { id: 't2', key: 'ENG-2', title: 'Book the venue', statusKind: 'unstarted', statusName: 'To do', assigneeName: null, dueDate: null },
  { id: 't3', key: 'ENG-3', title: 'Send invitations', statusKind: 'completed', statusName: 'Done', assigneeName: 'Kofi Mensah', dueDate: null },
  { id: 't4', key: 'ENG-4', title: '<img src=x onerror=alert(1)>', statusKind: 'backlog', statusName: 'Backlog', assigneeName: null, dueDate: null },
];
const fetchState = vi.hoisted(() => ({ status: 200 }));
vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.includes('/work/projects/p1/tasks')) return new Response('{}', { status: 404 });
  return new Response(JSON.stringify(fetchState.status === 200 ? tasks : {}), { status: fetchState.status, headers: { 'content-type': 'application/json' } });
});

const page = (view: 'list' | 'board'): JSONContent => ({
  type: 'doc',
  content: [{ type: 'taskView', attrs: { projectId: 'p1', projectName: 'Launch', view } }, { type: 'paragraph' }],
});

function mount(content: JSONContent) {
  const element = document.createElement('div');
  document.body.append(element);
  return { editor: new Editor({ element, extensions: wikiExtensions(), content }), element };
}

describe('task view in a wiki page', () => {
  it('shows the open tasks of a project as a list, safely', async () => {
    fetchState.status = 200;
    const { editor, element } = mount(page('list'));
    await vi.waitFor(() => expect(element.textContent).toContain('Write the brief'));
    expect(element.textContent).toContain('Book the venue');
    expect(element.textContent).toContain('Priya Raman');
    expect(element.textContent).not.toContain('Send invitations'); // done work is left out of the list
    expect(element.querySelector('img')).toBeNull(); // task titles are text, never markup
    expect(element.textContent).toContain('<img src=x onerror=alert(1)>');
    editor.destroy();
  });

  it('shows a board with a column per stage', async () => {
    fetchState.status = 200;
    const { editor, element } = mount(page('board'));
    await vi.waitFor(() => expect(element.textContent).toContain('In progress (1)'));
    expect(element.textContent).toContain('To do (2)');
    expect(element.textContent).toContain('Done (1)');
    editor.destroy();
  });

  it('says so, and shows nothing of the project, when the reader has no access', async () => {
    fetchState.status = 404;
    const { editor, element } = mount(page('list'));
    await vi.waitFor(() => expect(element.textContent).toContain('don’t have access'));
    expect(element.textContent).not.toContain('Write the brief');
    editor.destroy();
  });

  it('is kept in the page, exports as a link, and is offered in the slash menu', () => {
    const e = new Editor({ extensions: wikiExtensions(), content: page('board') });
    expect(JSON.stringify(e.getJSON())).toContain('"taskView"');
    expect(e.getHTML()).toContain('data-type="task-view"');
    expect(e.getMarkdown()).toContain('[Tasks in Launch](/work/projects/p1)');
    e.destroy();
    expect(filterSlashItems('task').map((i) => i.id)).toEqual(expect.arrayContaining(['tasks-list', 'tasks-board']));
  });
});
