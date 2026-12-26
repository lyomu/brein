import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { PageMenu, type PageMenuFlags, type PageMenuHandlers } from '@/components/wiki/page-menu';
import { editedLabel } from '@/components/wiki/page-view';
import type { WikiPage } from '@/lib/api';
import type { Appearance } from '@/lib/wiki/appearance';

import { axeViolations } from '../../../packages/design-system/test/axe';

const now = new Date().toISOString();
const page = (over: Partial<WikiPage> = {}): WikiPage => ({
  id: 'p-1', title: 'Handbook', parentId: null, path: [], access: 'owner', workspaceAccess: 'editor', state: null,
  stateSeq: 0, updates: [], children: [], createdBy: 'Amara Okafor', createdAt: now, updatedBy: 'Kofi Mensah', updatedAt: now,
  archived: false, locked: false, lockedBy: null, favourite: false, notifyMode: 'comments', draft: false, ...over,
});
const all: PageMenuFlags = { canEdit: true, canLock: true, canDuplicate: true };
const appearance: Appearance = { font: 'default', small: false, wide: false };

function handlers(): PageMenuHandlers {
  return {
    copyLink: vi.fn(), copyContents: vi.fn(), duplicate: vi.fn(), move: vi.fn(), history: vi.fn(), analytics: vi.fn(),
    notify: vi.fn(), lock: vi.fn(), trash: vi.fn(), exportAs: vi.fn(), importFile: vi.fn(), appearance: vi.fn(),
  };
}

async function open(p = page(), flags = all, h = handlers(), a = appearance) {
  const view = render(
    <TooltipProvider>
      <PageMenu page={p} flags={flags} appearance={a} handlers={h} />
    </TooltipProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'More page actions' }));
  return { h, view, menu: await screen.findByRole('dialog', { hidden: true }).catch(() => document.body) };
}
const option = (name: RegExp | string) => screen.getByRole('option', { name });

describe('the page menu', () => {
  it('lists every action and who last edited the page', async () => {
    await open();
    for (const label of ['Copy link', 'Copy page contents', 'Duplicate', 'Move to', 'Version history', 'Updates & analytics', 'Appearance & layout', 'Notify me', 'Lock page', 'Move to Trash', 'More']) {
      // The icon's name is part of each option's text, so match the end of it (Notify me also shows its value).
      const names = screen.getAllByRole('option').map((o) => o.textContent ?? '');
      expect(names.some((n) => n.includes(label) && !n.includes(`${label} `)), `${label} in ${names.join(' | ')}`).toBe(true);
    }
    expect(option(/Notify me/)).toHaveTextContent('Comments');
    expect(screen.getByText('Last edited')).toBeInTheDocument();
    expect(screen.getByText(/Kofi Mensah/)).toBeInTheDocument();
  });

  it('publishes a draft and moves a published page back to drafts', async () => {
    const draft = await open(page({ draft: true }), all, { ...handlers(), setDraft: vi.fn() });
    await userEvent.click(option(/Publish/));
    expect(draft.h.setDraft).toHaveBeenCalledWith(false);
  });

  it('offers "Move back to drafts" on a published page', async () => {
    const { h } = await open(page(), all, { ...handlers(), setDraft: vi.fn() });
    await userEvent.click(option(/Move back to drafts/));
    expect(h.setDraft).toHaveBeenCalledWith(true);
  });

  it('runs an action and closes', async () => {
    const { h } = await open();
    await userEvent.click(option(/Duplicate/));
    expect(h.duplicate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument());
  });

  it('hides what a person cannot do', async () => {
    await open(page({ access: 'viewer' }), { canEdit: false, canLock: false, canDuplicate: false });
    for (const label of [/Duplicate/, /Move to$/, /Move to Trash/, /Lock page/, /Updates & analytics/]) {
      expect(screen.queryByRole('option', { name: label })).not.toBeInTheDocument();
    }
    expect(option(/Copy link/)).toBeInTheDocument();
    expect(option(/Version history/)).toBeInTheDocument();
  });

  it('searches every action, including ones inside sub-views', async () => {
    const { h } = await open();
    await userEvent.type(screen.getByPlaceholderText('Search actions…'), 'export');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Export as Markdown'), expect.stringContaining('Export as HTML'), expect.stringContaining('Export as PDF'), expect.stringContaining('Export as Word (.docx)')]),
    );
    expect(screen.queryByRole('option', { name: /Duplicate/ })).not.toBeInTheDocument();
    await userEvent.click(option(/Export as HTML/));
    expect(h.exportAs).toHaveBeenCalledWith('html');
  });

  it('shows a message when nothing matches', async () => {
    await open();
    await userEvent.type(screen.getByPlaceholderText('Search actions…'), 'zzzzzz');
    expect(await screen.findByText('No actions match.')).toBeInTheDocument();
  });

  it('locks and unlocks without closing, and shows the lock state', async () => {
    const { h, view } = await open();
    expect(option(/Lock page/)).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(option(/Lock page/));
    expect(h.lock).toHaveBeenCalledWith(true);
    expect(screen.getByPlaceholderText('Search actions…')).toBeInTheDocument();
    view.rerender(
      <TooltipProvider>
        <PageMenu page={page({ locked: true, lockedBy: 'Amara Okafor' })} flags={all} appearance={appearance} handlers={h} />
      </TooltipProvider>,
    );
    expect(option(/Lock page/)).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(option(/Lock page/));
    expect(h.lock).toHaveBeenLastCalledWith(false);
  });

  it('chooses who to notify, marking the current choice', async () => {
    const { h } = await open(page({ notifyMode: 'all' }));
    await userEvent.click(option(/Notify me/));
    expect(option(/All changes/)).toHaveAttribute('aria-checked', 'true');
    expect(option(/Comments only/)).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(option(/Nothing/));
    expect(h.notify).toHaveBeenCalledWith('none');
    await userEvent.click(screen.getByRole('button', { name: /Notify me/ }));
    expect(screen.getByPlaceholderText('Search actions…')).toBeInTheDocument();
  });

  it('changes font, small text and full width', async () => {
    const { h } = await open(page(), all, handlers(), { font: 'serif', small: true, wide: false });
    await userEvent.click(option(/Appearance & layout/));
    expect(option(/Font: Serif/)).toHaveAttribute('aria-checked', 'true');
    expect(option(/Small text/)).toHaveAttribute('aria-checked', 'true');
    expect(option(/Full width/)).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(option(/Font: Mono/));
    expect(h.appearance).toHaveBeenLastCalledWith({ font: 'mono' });
    await userEvent.click(option(/Full width/));
    expect(h.appearance).toHaveBeenLastCalledWith({ wide: true });
    await userEvent.click(option(/Small text/));
    expect(h.appearance).toHaveBeenLastCalledWith({ small: false });
  });

  it('offers export under More and import only to people who can edit', async () => {
    const { h } = await open();
    await userEvent.click(option(/^more_horiz\s*More|More$/));
    await userEvent.click(option(/Export as Markdown/));
    expect(h.exportAs).toHaveBeenCalledWith('markdown');
    await userEvent.click(screen.getByRole('button', { name: 'More page actions' }));
    await userEvent.click(option(/More$/));
    expect(option(/Import a file/)).toBeInTheDocument();
    const file = new File(['# Hi'], 'hi.md');
    await userEvent.upload(screen.getByLabelText('Choose a file to import'), file);
    expect(h.importFile).toHaveBeenCalledWith(file);
  });

  it('has no accessibility violations when open', async () => {
    await open();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe('the "edited" label', () => {
  const at = new Date('2026-12-18T12:00:00');
  it.each([
    [new Date('2026-12-18T11:59:40'), 'Edited just now'],
    [new Date('2026-12-18T11:55:00'), 'Edited 5 min ago'],
    [new Date('2026-12-18T11:01:00'), 'Edited 59 min ago'],
  ])('says %s as "%s"', (when, text) => {
    expect(editedLabel(when.toISOString(), at)).toBe(text);
  });
  it('says today at the time, or the date for older edits', () => {
    expect(editedLabel(new Date('2026-12-18T08:30:00').toISOString(), at)).toMatch(/^Edited today at /);
    expect(editedLabel(new Date('2026-11-02T08:30:00').toISOString(), at)).toMatch(/^Edited (Nov|2)/);
  });
});
