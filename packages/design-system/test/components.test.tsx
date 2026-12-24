import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { DataList, Dropdown, Field, Input, List, ListRow, Page, PasswordInput, Section } from '../src';
import { axeViolations } from './axe';

describe('PasswordInput', () => {
  it('shows and hides the password without sending the form', async () => {
    const send = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={send}><Field id="pw" label="Password"><PasswordInput id="pw" /></Field></form>);
    const box = screen.getByLabelText('Password');
    expect(box).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(box).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(box).toHaveAttribute('type', 'password');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Dropdown', () => {
  it('offers an empty choice and reports it as an empty value', async () => {
    const seen: string[] = [];
    function Demo() {
      const [v, setV] = useState('a');
      return <Field id="d" label="Project"><Dropdown id="d" value={v} onChange={(x) => { seen.push(x); setV(x); }} options={[{ value: '', label: 'None' }, { value: 'a', label: 'Alpha' }]} /></Field>;
    }
    render(<Demo />);
    const box = screen.getByRole('combobox', { name: 'Project' });
    expect(box).toHaveTextContent('Alpha');
    await userEvent.click(box);
    await userEvent.click(await screen.findByRole('option', { name: 'None' }));
    expect(seen).toEqual(['']);
    expect(box).toHaveTextContent('None');
  });
});

describe('DataList', () => {
  const rows = [{ id: '1', name: 'Beta', n: 2, open: true }, { id: '2', name: 'Alpha', n: 10, open: false }, { id: '3', name: 'Gamma', n: 1, open: true }];
  const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent);

  it('searches, filters and sorts, and clears again', async () => {
    const { container } = render(
      <main><h1>Things</h1>
        <DataList label="Things" rows={rows} rowKey={(r) => r.id} search={(r) => r.name} initialSort={{ key: 'name' }}
          columns={[{ key: 'name', header: 'Name', cell: (r) => r.name, sort: (r) => r.name }, { key: 'n', header: 'Count', cell: (r) => r.n, sort: (r) => r.n, align: 'right' }]}
          filters={[{ key: 'open', label: 'State', options: [{ value: 'yes', label: 'Open' }], matches: (r) => r.open }]} />
      </main>,
    );
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    await userEvent.click(screen.getByRole('button', { name: 'Count' }));
    expect(names()).toEqual(['Gamma', 'Beta', 'Alpha']);
    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Open' }));
    expect(names()).toEqual(['Gamma', 'Beta']);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(names()).toHaveLength(3);
  });
});

describe('Page', () => {
  it('has one h1, sections below it, and no accessibility problems', async () => {
    const { container } = render(
      <main>
        <Page title="Leave" description="Who is away" actions={<button type="button">Ask</button>}>
          <Section title="Waiting"><List><ListRow title="Kofi" detail="2 days" meta="Pending" /></List></Section>
          <Field id="x" label="Name" error="Needed"><Input id="x" aria-describedby="x-error" /></Field>
        </Page>
      </main>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Leave' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Waiting' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
