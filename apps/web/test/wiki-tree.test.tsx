import { createEvent, fireEvent, render, screen } from '@testing-library/react';

import { WikiTree } from '@/components/wiki/wiki-tree';
import type { WikiPageNode } from '@/lib/api';
import { isWithin, planMove, siblings } from '@/lib/wiki/tree-move';

const page = (id: string, parentId: string | null, position: number): WikiPageNode => ({
  id,
  parentId,
  position,
  title: id.toUpperCase(),
  updatedAt: '2026-01-01T00:00:00Z',
  visibility: 'workspace',
  draft: false,
});

// A, B, C at the top; B has subpages B1, B2.
const pages = [page('c', null, 3), page('a', null, 1), page('b', null, 2), page('b2', 'b', 2), page('b1', 'b', 1)];

describe('planMove', () => {
  it('lists siblings in position order', () => {
    expect(siblings(pages, null).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(siblings(pages, 'b').map((p) => p.id)).toEqual(['b1', 'b2']);
  });

  it('nests a page inside another, after its last subpage', () => {
    expect(planMove(pages, 'a', 'b', 'inside')).toEqual({ parentId: 'b', position: 3 });
    expect(planMove(pages, 'a', 'c', 'inside')).toEqual({ parentId: 'c', position: 1 });
  });

  it('puts a page halfway between its new neighbours', () => {
    expect(planMove(pages, 'c', 'b', 'before')).toEqual({ parentId: null, position: 1.5 });
    expect(planMove(pages, 'a', 'b', 'after')).toEqual({ parentId: null, position: 2.5 });
    expect(planMove(pages, 'b', 'a', 'after')).toBeNull(); // already there
    expect(planMove(pages, 'a', 'c', 'after')).toEqual({ parentId: null, position: 4 });
    expect(planMove(pages, 'c', 'a', 'before')).toEqual({ parentId: null, position: 0 });
  });

  it('moves a subpage to the top level', () => {
    expect(planMove(pages, 'b1', 'c', 'after')).toEqual({ parentId: null, position: 4 });
  });

  it('refuses to drop a page on itself or inside its own subpages', () => {
    expect(planMove(pages, 'b', 'b', 'inside')).toBeNull();
    expect(planMove(pages, 'b', 'b1', 'inside')).toBeNull();
    expect(planMove(pages, 'b', 'b2', 'after')).toBeNull();
    expect(isWithin(pages, 'b2', 'b')).toBe(true);
    expect(isWithin(pages, 'a', 'b')).toBe(false);
  });
});

describe('WikiTree drag and drop', () => {
  const rect = { top: 0, height: 100 } as DOMRect;

  function row(name: string) {
    const el = screen.getByRole('link', { name: new RegExp(`${name}$`) }).parentElement as HTMLElement;
    el.getBoundingClientRect = () => rect;
    return el;
  }

  function drag(from: string, to: string, y: number) {
    const data = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(row(from), { dataTransfer: data });
    // jsdom has no DragEvent, so the pointer position has to be put on the events by hand.
    for (const type of ['dragOver', 'drop'] as const) {
      const event = createEvent[type](row(to), { dataTransfer: data });
      Object.defineProperty(event, 'clientY', { value: y });
      fireEvent(row(to), event);
    }
  }

  it('shows pages in position order, with nested pages under their parent', () => {
    render(<WikiTree pages={pages} currentId="b1" />);
    const names = screen.getAllByRole('link').map((l) => l.textContent?.replace(/^(description|lock)/, ''));
    expect(names).toEqual(['A', 'B', 'B1', 'B2', 'C']);
  });

  it('is not draggable without a move handler', () => {
    render(<WikiTree pages={pages} />);
    expect(row('A')).toHaveAttribute('draggable', 'false');
  });

  it('nests a page when it is dropped on the middle of a row', () => {
    const onMove = vi.fn();
    render(<WikiTree pages={pages} onMove={onMove} />);
    drag('A', 'C', 50);
    expect(onMove).toHaveBeenCalledWith('a', { parentId: 'c', position: 1 });
  });

  it('reorders when dropped on the edge of a row', () => {
    const onMove = vi.fn();
    render(<WikiTree pages={pages} onMove={onMove} />);
    drag('C', 'B', 5);
    expect(onMove).toHaveBeenCalledWith('c', { parentId: null, position: 1.5 });
  });

  it('ignores a drop onto its own subpage', () => {
    const onMove = vi.fn();
    render(<WikiTree pages={pages} currentId="b1" onMove={onMove} />);
    drag('B', 'B1', 50);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('opens the branch it moved a page into', () => {
    render(<WikiTree pages={pages} onMove={vi.fn()} />);
    expect(screen.queryByText('B1')).toBeNull();
    drag('A', 'B', 50);
    expect(screen.getByText('B1')).toBeInTheDocument();
  });
});
