import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

const mockApi = { get: vi.fn() };
const mockAuth = { user: null, loading: false, api: mockApi, getPublicStats: vi.fn(), getDonations: vi.fn() };
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth, apiError: () => 'Server unavailable', AuthProvider: ({ children }) => children }));
vi.mock('./context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0 }), NotificationProvider: ({ children }) => children }));
vi.mock('./context/TrackingContext', () => ({ useTracking: () => ({ activeDeliveries: [] }), TrackingProvider: ({ children }) => children }));
vi.mock('react-leaflet', () => ({ MapContainer: ({ children }) => <div>{children}</div>, TileLayer: () => null, CircleMarker: ({ children }) => <div>{children}</div>, Popup: ({ children }) => <div>{children}</div> }));
beforeEach(() => {
  window.history.pushState({}, '', '/');
  mockAuth.user = null; mockAuth.loading = false; mockAuth.sessionError = ''; mockAuth.sessionExit = null; mockAuth.verifySession = vi.fn(); mockAuth.clearSessionExit = vi.fn();
  mockAuth.getPublicStats.mockResolvedValue({ totalDonors: 0, totalRecipients: 0, totalDonations: 0, successRate: 0 });
  mockApi.get.mockResolvedValue({ data: { states: {}, monthly: [], quantities: [], donations: [], totalPages: 0 } });
});
test('renders the FoodShare landing page and accessible navigation', async () => {
  render(<App />);
  expect(screen.getByRole('link', { name: 'FoodShare home' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Skip to content' })).toBeInTheDocument();
  await screen.findByText('Good food. A clear path.');
});
test('authenticated public-route visitors reach the real dashboard route', async () => {
  mockAuth.user = { _id: 'operator', role: 'admin', profile: { firstName: 'Admin' } };
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Welcome back, Admin.' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/dashboard');
});
test('recipient cannot enter donor creation page', async () => {
  mockAuth.user = { _id: 'recipient', role: 'recipient', profile: { firstName: 'Recipient' } };
  window.history.pushState({}, '', '/create-donation'); render(<App />);
  expect(await screen.findByRole('heading', { name: 'Welcome back, Recipient.' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/dashboard');
});
test('unknown routes provide a recovery link', () => {
  window.history.pushState({}, '', '/missing-page'); render(<App />);
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Browse available food' })).toHaveAttribute('href', '/donations');
});
test('a temporarily unavailable saved session provides recovery on a protected route', () => {
  window.history.pushState({}, '', '/requests?request=fixture');
  mockAuth.sessionError = 'Network unavailable';
  render(<App />);
  expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Retry session' }));
  expect(mockAuth.verifySession).toHaveBeenCalledTimes(1);
  expect(window.location.search).toBe('?request=fixture');
});
test('explicit logout on a protected route returns home', async () => {
  window.history.pushState({}, '', '/requests');
  mockAuth.sessionExit = 'logout';
  render(<App />);
  await screen.findByText('Good food. A clear path.');
  expect(window.location.pathname).toBe('/');
  expect(mockAuth.clearSessionExit).toHaveBeenCalledTimes(1);
});
test('the features anchor receives scroll and focus', async () => {
  window.history.pushState({}, '', '/#features');
  const previous = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    render(<App />);
    await screen.findByText('Good food. A clear path.');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Engineered for Modern Efficiency' })).toHaveFocus();
  } finally { Element.prototype.scrollIntoView = previous; }
});
