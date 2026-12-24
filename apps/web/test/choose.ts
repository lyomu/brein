import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Picks an option from a design-system Dropdown, as a person would. */
export async function choose(dropdown: HTMLElement, option: string | RegExp) {
  await userEvent.click(dropdown);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}
