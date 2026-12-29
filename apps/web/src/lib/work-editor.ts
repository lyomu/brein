/*
 * The editor for task descriptions and comments (ADR 0016 update): formatted as you type, kept as
 * Markdown. Mentions are written <@membershipId>, the same as in chat; pictures are task files, shown
 * through /api/v1/files/{id}/picture, which serves only real pictures.
 */
import { Extension, Node, type AnyExtension } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { apiUrl } from './company';

export interface MentionPerson {
  id: string;
  name: string;
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
// Kept without the company; shown with it (ADR 0052), and read back either way when pasted.
const PICTURE = new RegExp(`^/api/v1/(?:w/[a-z0-9-]+/)?files/(${UUID})/picture$`);
const stored = (src: string) => src.replace(/^\/api\/v1\/w\/[a-z0-9-]+\/files\//, '/api/v1/files/');

/** The address a task file is shown at inside text. */
export const pictureUrl = (fileId: string) => `/api/v1/files/${fileId}/picture`;
/** Only task-file pictures are shown; while writing, a picture not uploaded yet is a blob: address. */
export const isTaskPicture = (src: string) => PICTURE.test(src);
const showable = (src: string) => isTaskPicture(src) || src.startsWith('blob:');

/** Someone mentioned: shown as @name, written <@id>. */
export const Mention = Node.create<{ nameOf: (id: string) => string | undefined }>({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addOptions() {
    return { nameOf: () => undefined };
  },
  addAttributes() {
    return {
      id: { default: '', parseHTML: (el) => el.getAttribute('data-id') ?? '' },
      label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '' },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-type="mention"]' }];
  },
  renderHTML({ node }) {
    const { id, label } = node.attrs as { id: string; label: string };
    const name = label || this.options.nameOf(id) || 'someone';
    return ['span', { 'data-type': 'mention', 'data-id': id, 'data-label': name, class: 'task-mention' }, `@${name}`];
  },
  renderText({ node }) {
    return `@${(node.attrs as { label: string }).label || 'someone'}`;
  },
  markdownTokenizer: {
    name: 'mention',
    level: 'inline',
    start: (src: string) => src.indexOf('<@'),
    tokenize: (src: string) => {
      const m = new RegExp(`^<@(${UUID})>`).exec(src);
      return m ? { type: 'mention', raw: m[0], id: m[1] } : undefined;
    },
  },
  parseMarkdown(token, h) {
    const id = String(token.id ?? '');
    return h.createNode('mention', { id, label: this.options.nameOf(id) ?? '' });
  },
  renderMarkdown(node) {
    return `<@${(node.attrs as { id: string }).id}>`;
  },
});

/** A picture inside the text: a task file, never an outside address. */
export const TaskPicture = Node.create({
  name: 'taskPicture',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  markdownTokenName: 'image',
  addAttributes() {
    return {
      src: { default: '', parseHTML: (el) => stored(el.getAttribute('src') ?? '') },
      alt: { default: '', parseHTML: (el) => el.getAttribute('alt') ?? '' },
    };
  },
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: (el) => (showable((el as HTMLElement).getAttribute('src') ?? '') ? null : false) }];
  },
  renderHTML({ node }) {
    const { src, alt } = node.attrs as { src: string; alt: string };
    if (!showable(src)) return ['span', {}, alt || 'picture'];
    return ['img', { src: apiUrl(src), alt, class: 'task-picture', loading: 'lazy' }];
  },
  parseMarkdown(token, h) {
    const src = String(token.href ?? '');
    if (!showable(src)) return h.createTextNode(String(token.text ?? ''));
    return h.createNode('taskPicture', { src, alt: String(token.text ?? '') });
  },
  renderMarkdown(node) {
    const { src, alt } = node.attrs as { src: string; alt: string };
    return `![${(alt || 'picture').replace(/[[\]]/g, '')}](${src})`;
  },
});

export type MentionBridge = {
  start: (props: SuggestionProps<MentionPerson, MentionPerson>) => void;
  update: (props: SuggestionProps<MentionPerson, MentionPerson>) => void;
  exit: () => void;
  key: (event: KeyboardEvent) => boolean;
};

/** Typing "@" suggests people; the React list in task-editor is driven through the bridge. */
const MentionSuggest = Extension.create<{ bridge: MentionBridge | null; people: () => MentionPerson[] }>({
  name: 'mentionSuggest',
  addOptions() {
    return { bridge: null, people: () => [] };
  },
  addProseMirrorPlugins() {
    const { bridge, people } = this.options;
    if (!bridge) return [];
    return [
      Suggestion<MentionPerson, MentionPerson>({
        editor: this.editor,
        char: '@',
        allowSpaces: true,
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.name.startsWith('codeBlock'),
        items: ({ query }) => {
          const q = query.trim().toLowerCase();
          return people().filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 8);
        },
        command: ({ editor, range, props }) => {
          editor.chain().focus().insertContentAt(range, [{ type: 'mention', attrs: { id: props.id, label: props.name } }, { type: 'text', text: ' ' }]).run();
        },
        render: () => ({
          onStart: bridge.start,
          onUpdate: bridge.update,
          onExit: bridge.exit,
          onKeyDown: ({ event }: SuggestionKeyDownProps) => bridge.key(event),
        }),
      }),
    ];
  },
});

/** Everything the task editor knows. Without a bridge (as when reading Markdown in tests) there are no suggestions. */
export function taskExtensions({ placeholder = '', bridge = null, people = () => [] }: {
  placeholder?: string;
  bridge?: MentionBridge | null;
  people?: () => MentionPerson[];
} = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
    }),
    Placeholder.configure({ placeholder }),
    Markdown,
    Mention.configure({ nameOf: (id) => people().find((p) => p.id === id)?.name }),
    TaskPicture,
    MentionSuggest.configure({ bridge, people }),
  ];
}

/** Replaces pictures not uploaded yet (blob: addresses) once they have been, in saved Markdown. */
export function swapPictures(markdown: string, uploaded: Map<string, string>): string {
  return markdown.replace(/\]\((blob:[^)\s]+)\)/g, (whole, blob: string) => {
    const id = uploaded.get(blob);
    return id ? `](${pictureUrl(id)})` : '](#)';
  });
}

/** True when a saved text has nothing in it but spaces. */
export const isBlank = (markdown: string) => markdown.replace(/&nbsp;|\u00a0/g, ' ').trim() === '';
