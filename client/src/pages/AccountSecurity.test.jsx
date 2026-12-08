import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import AccountSecurity from './AccountSecurity';

const mockPost = vi.fn();
vi.mock('../context/AuthContext', () => ({ api: { post: (...args) => mockPost(...args) }, apiError: error => error.message }));
beforeEach(() => mockPost.mockReset());

test('email verification removes the fragment and submits the current password', async () => {
  window.history.replaceState(null, '', '/verify-email#token=fixture-link');
  mockPost.mockResolvedValue({ data: { message: 'Email verified' } });
  render(<BrowserRouter><AccountSecurity action="verify-email" /></BrowserRouter>);
  expect(window.location.hash).toBe('');
  expect(screen.queryByLabelText(/^New password/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^Current password/), { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify your email' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Email verified');
  expect(mockPost).toHaveBeenCalledWith('/auth/verify-email', { token: 'fixture-link', password: 'fixture-password' });
});
test('password reset requires matching new passwords', () => {
  window.history.replaceState(null, '', '/reset-password#token=fixture-link');
  render(<BrowserRouter><AccountSecurity action="reset-password" /></BrowserRouter>);
  fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: 'fixture-password' } });
  fireEvent.change(screen.getByLabelText(/^Confirm new password/), { target: { value: 'different-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset your password' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords must match');
  expect(mockPost).not.toHaveBeenCalled();
});
