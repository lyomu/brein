import { fireEvent, render, screen } from '@testing-library/react';

import { ForgotPasswordForm } from '@/components/auth/forgot-password-form';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';

import { axeViolations } from '../../../packages/design-system/test/axe';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => search,
}));

describe('password reset screens', () => {
  it('asks for an email and is accessible', async () => {
    const { container } = render(<ForgotPasswordForm />);
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('explains a link without a token', () => {
    search = new URLSearchParams();
    render(<ResetPasswordForm />);
    expect(screen.getByRole('heading', { name: 'This link is incomplete' })).toBeInTheDocument();
  });

  it('blocks saving until both passwords match, and is accessible', async () => {
    search = new URLSearchParams('token=abc');
    const { container } = render(<ResetPasswordForm />);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a long new password' } });
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'something else' } });
    expect(screen.getByRole('alert')).toHaveTextContent('don’t match');
    expect(screen.getByRole('button', { name: 'Set new password' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'a long new password' } });
    expect(screen.getByRole('button', { name: 'Set new password' })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });
});
