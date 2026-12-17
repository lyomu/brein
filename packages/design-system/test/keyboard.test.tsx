import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  Button,
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from '../src';
import { axeViolations } from './axe';

describe('Dialog', () => {
  function Example() {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button>Invite</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Invite a teammate</DialogTitle>
          <DialogDescription>They get an email.</DialogDescription>
          <Input aria-label="Email" />
        </DialogContent>
      </Dialog>
    );
  }

  it('is a named modal dialog, traps focus, closes on Escape and returns focus', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Invite' });

    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Invite a teammate' });
    // Radix makes the page behind inert to assistive tech with aria-hidden.
    expect(trigger.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    // Tab cycles within the dialog (input, close button), never escaping to the page.
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger.closest('[aria-hidden="true"]')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

describe('DropdownMenu', () => {
  it('opens from the keyboard, moves with arrows, and selects with Enter', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={onDelete}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    screen.getByRole('button', { name: 'Actions' }).focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onEdit).not.toHaveBeenCalled();
  });
});

describe('Command', () => {
  it('filters by typing and runs the selected item with Enter', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Command label="Command search">
        <CommandInput />
        <CommandList>
          <CommandGroup heading="Go to">
            <CommandItem onSelect={() => onSelect('knowledge')}>Knowledge</CommandItem>
            <CommandItem onSelect={() => onSelect('workforce')}>AI Workforce</CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>,
    );

    await user.type(screen.getByRole('combobox', { name: 'Command search' }), 'workf');
    expect(screen.queryByRole('option', { name: 'Knowledge' })).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('workforce');
  });
});
