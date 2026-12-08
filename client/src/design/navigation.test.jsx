import { render, screen, fireEvent } from '@testing-library/react';
import { navigation } from './navigation';
import AppearancePreferences from '../components/AppearancePreferences';
test('role navigation exposes the appropriate workspaces', () => {
  expect(navigation('volunteer').map(([, url]) => url)).not.toContain('/admin');
  expect(navigation('donor').map(([, url]) => url)).not.toContain('/recommendations');
  expect(navigation('recipient').map(([, url]) => url)).not.toContain('/create-donation');
  expect(navigation('admin').map(([, url]) => url)).toContain('/admin');
});
test('display density stores only a non-secret preference', () => {
  localStorage.setItem('foodshare-density', 'compact');
  render(<AppearancePreferences />);
  expect(document.documentElement.dataset.density).toBe('compact');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Table density' }));
  fireEvent.click(screen.getByRole('option', { name: 'Comfortable' }));
  expect(localStorage.getItem('foodshare-density')).toBe('comfortable');
});
