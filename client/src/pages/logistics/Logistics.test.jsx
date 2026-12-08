import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DeliveryDashboard from './DeliveryDashboard';
import DeliveryDetail from './DeliveryDetail';
import DeliveryTracking from './DeliveryTracking';
import DonationDetail from '../DonationDetail';

const account = { user: {}, api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getDonationById: vi.fn() };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => account, apiError: error => error.message }));
vi.mock('../../context/NotificationContext', () => ({ useNotifications: () => ({}) }));
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>, CircleMarker: ({ children }) => <div>{children}</div>,
  Popup: ({ children }) => <div>{children}</div>, TileLayer: () => null, Polyline: () => null,
  useMap: () => ({ setView: vi.fn(), fitBounds: vi.fn() })
}));

const path = '/deliveries/test-task';
const delivery = {
  _id: 'test-task', donation: 'test-food', donor: 'donor', recipient: 'recipient', volunteer: 'volunteer',
  title: 'Prepared food assignment', quantity: { amount: 4, unit: 'servings' },
  status: 'assigned', pickupCity: 'Pune', destinationCity: 'Pune', thread: 1, canTrack: true,
  pickup: { street: 'Fixture pickup address', city: 'Pune', coordinates: [73.85, 18.52] },
  dropoff: { street: 'Fixture drop-off address', city: 'Pune', coordinates: [73.87, 18.53] },
  pickupEnd: '2030-01-01T12:00:00Z', deadline: '2030-01-01T13:00:00Z'
};
const show = (element, url = path, pattern = '/deliveries/:id') =>
  render(<MemoryRouter initialEntries={[url]}><Routes><Route path={pattern} element={element} /></Routes></MemoryRouter>);

let originalGeolocation;
beforeEach(() => {
  vi.resetAllMocks();
  account.user = { role: 'volunteer', _id: 'volunteer' };
  originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
});
afterEach(() => {
  vi.restoreAllMocks();
  if (originalGeolocation) Object.defineProperty(navigator, 'geolocation', originalGeolocation);
  else delete navigator.geolocation;
});

test('an approved volunteer can decline a recommendation and see delivery history', async () => {
  account.api.get.mockImplementation(url => {
    if (url === '/deliveries/volunteer/profile') return Promise.resolve({ data: { profile: null, verification: 'verified' } });
    if (url === '/deliveries/recommendations') return Promise.resolve({ data: { tasks: [{ ...delivery, status: 'available' }], totalPages: 1 } });
    return Promise.resolve({ data: { deliveries: [{ ...delivery, title: 'Previous delivery', status: 'delivered' }], totalPages: 1 } });
  });
  account.api.post.mockResolvedValue({ data: {} });
  show(<DeliveryDashboard />, '/deliveries', '/deliveries');
  expect(await screen.findByRole('heading', { name: 'Volunteer delivery dashboard' })).toBeInTheDocument();
  expect(await screen.findByText('Previous delivery')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
  await waitFor(() => expect(account.api.post).toHaveBeenCalledWith(path + '/actions/decline'));
});

test('only the current handover holder sees code issuance and chat can mark unread messages', async () => {
  const consoleError = vi.spyOn(console, 'error');
  account.user = { role: 'donor', _id: 'donor' };
  account.api.get.mockImplementation(url => {
    if (url.endsWith('/tracking')) return Promise.resolve({ data: { available: true, sharing: false } });
    if (url.endsWith('/messages')) return Promise.resolve({ data: {
      messages: [{ _id: 'message', sender: 'recipient', sequence: 2, body: 'Ready for handover.', createdAt: new Date().toISOString() }],
      unread: 1
    } });
    return Promise.resolve({ data: { delivery, events: [], restricted: false } });
  });
  account.api.post.mockImplementation(url => url.endsWith('/proof/pickup')
    ? Promise.resolve({ data: { code: '00001234', expiresAt: new Date().toISOString() } }) : Promise.resolve({}));
  show(<DeliveryDetail />);
  fireEvent.click(await screen.findByRole('button', { name: 'Generate pickup code' }));
  expect(await screen.findByText('00001234')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Generate delivery code' })).not.toBeInTheDocument();
  expect(await screen.findByText('Ready for handover.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mark conversation read' }));
  await waitFor(() => expect(account.api.post).toHaveBeenCalledWith(path + '/messages/read', { through: 2 }));
  expect(consoleError.mock.calls.flat().some(value => String(value).includes('Encountered two children with the same key'))).toBe(false);
});

test('browser tracking starts only after consent and clears the watch when stopped', async () => {
  const geolocation = { watchPosition: vi.fn().mockReturnValue(42), clearWatch: vi.fn() };
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  let sharing = false;
  account.api.get.mockImplementation(() => Promise.resolve({ data: { available: true, sharing, location: null } }));
  account.api.put.mockImplementation((url, body) => {
    if (url.endsWith('/consent')) sharing = body.enabled;
    return Promise.resolve({ data: { consentId: 'consent' } });
  });
  show(<DeliveryTracking api={account.api} delivery={delivery} volunteer />);
  await screen.findByText('Live location is off.');
  expect(geolocation.watchPosition).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start location sharing' }));
  await waitFor(() => expect(geolocation.watchPosition).toHaveBeenCalledTimes(1));
  await act(async () => geolocation.watchPosition.mock.calls[0][0]({
    timestamp: Date.now(), coords: { longitude: 73.85, latitude: 18.52, accuracy: 10 }
  }));
  expect(account.api.put).toHaveBeenCalledWith(path + '/tracking', expect.objectContaining({ consentId: 'consent', coordinates: [73.85, 18.52] }),
    expect.objectContaining({ signal: expect.any(AbortSignal) }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop location sharing' }));
  await waitFor(() => expect(geolocation.clearWatch).toHaveBeenCalledWith(42));
  expect(account.api.put).toHaveBeenCalledWith(path + '/tracking/consent', { enabled: false, consentId: 'consent' });
});

test('the assigned volunteer can report a failed handover with a reason', async () => {
  account.api.get.mockImplementation(url => {
    if (url.endsWith('/tracking')) return Promise.resolve({ data: { available: true, sharing: false } });
    if (url.endsWith('/messages')) return Promise.resolve({ data: { messages: [], unread: 0 } });
    return Promise.resolve({ data: { delivery, events: [], restricted: false } });
  });
  account.api.post.mockResolvedValue({ data: {} });
  show(<DeliveryDetail />);
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Delivery action' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Fail'));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'The pickup was unavailable.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply delivery action' }));
  await waitFor(() => expect(account.api.post).toHaveBeenCalledWith(path + '/actions/fail',
    { reason: 'The pickup was unavailable.', code: undefined }));
});

test('a recipient with a delivery task sees its management link and cannot confirm direct pickup', async () => {
  account.user = { role: 'recipient', _id: 'recipient' };
  account.getDonationById.mockResolvedValue({ donation: { _id: 'test-food', title: 'Donation for courier', foodType: 'prepared',
    quantity: { amount: 4, unit: 'servings' }, claimedBy: { recipient: 'recipient' }, status: 'claimed',
    location: { address: { city: 'Pune' } }, deliveryId: 'test-task' } });
  show(<DonationDetail />, '/donations/test-food', '/donations/:id');
  expect(await screen.findByRole('link', { name: 'Manage volunteer delivery' })).toHaveAttribute('href', path);
  expect(screen.queryByRole('button', { name: /mark picked up/i })).not.toBeInTheDocument();
});
