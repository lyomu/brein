import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CustomiseNavDialog } from '@/components/shell/customise-nav-dialog';
import { arrange, ordered } from '@/lib/nav-choice';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const items = ['overview', 'work', 'people', 'mail', 'admin'].map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe('arranging the menu', () => {
  it('follows the saved order, and an area added later keeps its default place', () => {
    // 'people' was not in the saved order: it lands after 'work', where it is by default.
    expect(ids(ordered(items, ['mail', 'work', 'overview', 'admin']))).toEqual(['mail', 'work', 'people', 'overview', 'admin']);
    expect(ids(ordered(items, ['gone', 'work']))).toEqual(['overview', 'work', 'people', 'mail', 'admin']);
  });

  it('moves hidden areas to More, but never a fixed one', () => {
    const r = arrange(items, { order: [], hidden: ['mail', 'overview', 'admin'] }, new Set(['overview', 'admin']));
    expect(ids(r.shown)).toEqual(['overview', 'work', 'people', 'admin']);
    expect(ids(r.more)).toEqual(['mail']);
  });
});

describe('Customise navigation', () => {
  it('reorders from the keyboard, hides an area and saves, with no accessibility problems', async () => {
    const onSave = vi.fn(async () => undefined);
    render(<CustomiseNavDialog onClose={() => undefined} onSave={onSave} onReset={async () => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Customise navigation' });
    expect(within(dialog).getByRole('button', { name: 'Move Overview up' })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: 'Overview' })).toBeDisabled();

    within(dialog).getByRole('button', { name: 'Move People up' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByText('People moved to position 2 of 9.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Mail' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    const saved = onSave.mock.calls[0]![0] as unknown as { order: string[]; hidden: string[] };
    expect(saved.order.slice(0, 3)).toEqual(['overview', 'people', 'work']);
    expect(saved.hidden).toEqual(['mail']);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
