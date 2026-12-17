import { render, screen } from '@testing-library/react';

import { StatusChip, type StatusDefinition } from '../src';

const statuses: StatusDefinition[] = [
  { key: 'in_review', label: 'In review', tone: 'warning' },
  { key: 'done', label: 'Done', tone: 'success' },
];

describe('StatusChip', () => {
  it('shows the configured label for a known status', () => {
    render(<StatusChip status="in_review" statuses={statuses} />);
    expect(screen.getByText('In review')).toHaveClass('bg-warning-subtle');
  });

  it('falls back to a neutral chip labelled with the key for an unknown status', () => {
    render(<StatusChip status="archived" statuses={statuses} />);
    expect(screen.getByText('archived')).toHaveClass('bg-secondary');
  });
});
