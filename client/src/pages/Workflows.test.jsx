import { vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Donations from './Donations';
import DonationDetail from './DonationDetail';
import Login from './Login';
import Register from './Register';
import CreateDonation from './CreateDonation';
import Profile from './Profile';
import MapPage from './MapPage';
import AdminPanel from './AdminPanel';
import Requests from './Requests';
const mockAuth = { user: null, api: { get: vi.fn(), post: vi.fn() }, getDonations: vi.fn(), getDonationById: vi.fn(), claimDonation: vi.fn(), login: vi.fn(), clearError: vi.fn(), changePassword: vi.fn(), updateProfile: vi.fn(), logout: vi.fn(), error: null };
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth, apiError: error => error.message }));
vi.mock('../context/TrackingContext', () => ({ useTracking: () => ({ activeDeliveries: [], refresh: vi.fn() }) }));
vi.mock('react-leaflet', () => ({ useMapEvents: () => ({ getZoom: () => 11 }), Circle: () => null, MapContainer: ({ children }) => <div>{children}</div>, TileLayer: () => null, CircleMarker: ({ children }) => <div>{children}</div>, Popup: ({ children }) => <div>{children}</div> }));
const renderRoute = (element, path = '/', route = '/') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>);
const donation = { _id: 'food', title: 'Community vegetables', status: 'available', foodType: 'produce', description: 'Freshly packed vegetables', quantity: { amount: 2, unit: 'kilograms' }, preparationDate: new Date().toISOString(), expiryDate: new Date(Date.now() + 86400000).toISOString(), pickupWindow: { startTime: new Date().toISOString(), endTime: new Date(Date.now() + 3600000).toISOString() }, location: { address: { street: '12 Lane', city: 'Pune' } }, donor: { _id: 'donor', profile: { firstName: 'Donor' } } };
beforeEach(() => { vi.clearAllMocks(); mockAuth.user = null; mockAuth.getDonations.mockResolvedValue({ donations: [], total: 0, totalPages: 0 }); mockAuth.getDonationById.mockResolvedValue({ donation }); });
test('discovery displays server failures instead of silently showing no food', async () => {
  mockAuth.getDonations.mockResolvedValue({ donations: [], error: 'Database unavailable' });
  renderRoute(<Donations />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable');
});
test('discovery applies the available filter and server-backed pagination', async () => {
  renderRoute(<Donations />);
  await waitFor(() => expect(mockAuth.getDonations).toHaveBeenCalledWith(expect.objectContaining({ status: 'available', page: 1, limit: 9 }), expect.any(AbortSignal)));
});

test('submitted search makes one request and late results cannot replace it', async () => {
  let finish;
  mockAuth.getDonations.mockImplementation(({ search }) => search === 'vegetables'
    ? Promise.resolve({ donations: [donation], total: 1, totalPages: 1 })
    : new Promise(resolve => { finish = resolve; }));
  renderRoute(<Donations />);
  await waitFor(() => expect(mockAuth.getDonations).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText('Search food or city'), { target: { value: 'vegetables' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await screen.findByText(donation.title);
  await act(async () => finish({ donations: [{ ...donation, title: 'Old result' }], total: 1, totalPages: 1 }));
  expect(screen.queryByText('Old result')).not.toBeInTheDocument();
  expect(mockAuth.getDonations).toHaveBeenCalledTimes(2);
  expect(mockAuth.getDonations.mock.calls[0][1].aborted).toBe(true);
});

test('an expired claimant sees the closed window and no pickup action', async () => {
  mockAuth.user = { _id: 'recipient', role: 'recipient' };
  mockAuth.getDonationById.mockResolvedValue({ donation: { ...donation, status: 'expired', claimedBy: { recipient: 'recipient' } } });
  renderRoute(<DonationDetail />, '/donations/food', '/donations/:id');
  expect(await screen.findByText(/pickup window has closed/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mark Picked Up' })).not.toBeInTheDocument();
});

test('none is mutually exclusive with named allergens in the donation form', () => {
  mockAuth.user = { _id: 'donor', role: 'donor' };
  renderRoute(<CreateDonation />);
  const none = screen.getByRole('button', { name: 'NONE' });
  const nuts = screen.getByRole('button', { name: 'NUTS' });
  fireEvent.click(nuts); fireEvent.click(none);
  expect(nuts).toHaveAttribute('aria-pressed', 'false');
  expect(none).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(nuts);
  expect(none).toHaveAttribute('aria-pressed', 'false');
  expect(nuts).toHaveAttribute('aria-pressed', 'true');
});

test('invalid password confirmation never changes profile data', async () => {
  mockAuth.user = { _id: 'donor', role: 'donor', profile: { firstName: 'Asha', lastName: 'Patel' } };
  mockAuth.api.get.mockResolvedValue({ data: { sessions: [] } });
  renderRoute(<Profile />);
  expect(screen.getByRole('heading', { level: 1, name: 'Profile Settings' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'Current-password' } });
  fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'New-password' } });
  fireEvent.change(screen.getByLabelText('Confirm New Password'), { target: { value: 'Other-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('New passwords do not match');
  expect(mockAuth.updateProfile).not.toHaveBeenCalled();
  expect(mockAuth.changePassword).not.toHaveBeenCalled();
});

test('nearby map uses saved coordinates and radius and preserves the feed fallback on error', async () => {
  mockAuth.user = { _id: 'recipient', role: 'recipient', preferences: { maxDistance: 25 }, profile: { location: { coordinates: [73.85, 18.52] } } };
  mockAuth.api.get.mockResolvedValueOnce({ data: { donations: [] } });
  mockAuth.api.post.mockRejectedValueOnce(new Error('Map query unavailable'));
  renderRoute(<MapPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Use saved location' }));
  expect(await screen.findByText('Map query unavailable')).toBeInTheDocument();
  expect(mockAuth.api.post).toHaveBeenCalledWith('/donations/search',
    expect.objectContaining({ latitude: 18.52, longitude: 73.85, maxDistance: 25 }),
    expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(mockAuth.api.get).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'Browse locations in the food feed' })).toHaveAttribute('href', '/donations');
});

test('admin tabs ignore stale responses and load statistics independently', async () => {
  let finishMembers;
  mockAuth.api.get.mockImplementation(path => {
    if (path === '/admin/stats') return Promise.resolve({ data: { overview: { totalUsers: 2 } } });
    if (path === '/admin/users') return new Promise(resolve => { finishMembers = resolve; });
    return Promise.resolve({ data: { donations: [donation], totalPages: 1 } });
  });
  renderRoute(<AdminPanel />);
  await waitFor(() => expect(finishMembers).toBeDefined());
  fireEvent.click(screen.getByRole('tab', { name: 'Donation listings' }));
  await screen.findByText(donation.title);
  await act(async () => finishMembers({ data: { users: [], totalPages: 9 } }));
  expect(screen.getByText(donation.title)).toBeInTheDocument();
  expect(mockAuth.api.get.mock.calls.filter(([path]) => path === '/admin/stats')).toHaveLength(1);
});

test('request links filter to the target and the committer can release it', async () => {
  mockAuth.user = { _id: 'donor', role: 'donor' };
  const communityRequest = { _id: 'fixture', title: 'Community lunch', status: 'committed', urgency: 'medium', recipient: { _id: 'recipient' }, committedBy: { _id: 'donor' } };
  mockAuth.api.get.mockResolvedValueOnce({ data: { requests: [communityRequest], totalPages: 1 } })
    .mockResolvedValueOnce({ data: { requests: [{ ...communityRequest, committedBy: null, status: 'open' }], totalPages: 1 } });
  mockAuth.api.post.mockResolvedValue({});
  renderRoute(<Requests />, '/requests?request=fixture', '/requests');
  fireEvent.click(await screen.findByRole('button', { name: 'Release commitment' }));
  expect(await screen.findByRole('button', { name: 'Commit supplies' })).toBeInTheDocument();
  expect(mockAuth.api.get).toHaveBeenCalledWith('/requests', expect.objectContaining({ params: { request: 'fixture' } }));
  expect(mockAuth.api.post).toHaveBeenCalledWith('/requests/fixture/reopen');
});
test('guest donation details link to login before claiming', async () => {
  renderRoute(<DonationDetail />, '/donations/food', '/donations/:id');
  expect(await screen.findByRole('button', { name: 'Login to Claim' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Claim Listing' })).not.toBeInTheDocument();
});
test('recipient sees an actionable claim and its server rejection', async () => {
  mockAuth.user = { _id: 'recipient', role: 'recipient' }; mockAuth.claimDonation.mockResolvedValue({ success: false, error: 'Donation already claimed' });
  renderRoute(<DonationDetail />, '/donations/food', '/donations/:id');
  fireEvent.click(await screen.findByRole('button', { name: 'Claim Listing' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Donation already claimed');
});
test('donor has edit and cancellation actions for an owned listing', async () => {
  mockAuth.user = { _id: 'donor', role: 'donor' };
  renderRoute(<DonationDetail />, '/donations/food', '/donations/:id');
  expect(await screen.findByRole('button', { name: 'Edit donation' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel donation' })).toBeInTheDocument();
});
test('login submits entered credentials', async () => {
  mockAuth.login.mockResolvedValue({ success: false }); renderRoute(<Login />);
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'person@example.com' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'secret-password' } });
  fireEvent.click(screen.getByRole('button', { name: /sign in|log in|login/i }));
  await waitFor(() => expect(mockAuth.login).toHaveBeenCalledWith('person@example.com', 'secret-password', undefined));
});

test('registration explains mismatched passwords inline without submitting', async () => {
  mockAuth.register = vi.fn(); renderRoute(<Register />);
  fireEvent.change(screen.getByLabelText(/^email/i), { target: { value: 'person@example.com' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'Strong-password-123' } });
  fireEvent.change(screen.getByLabelText(/^confirm password/i), { target: { value: 'different-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
  expect(mockAuth.register).not.toHaveBeenCalled();
});

test('public onboarding accepts volunteer intent and ignores administrator escalation', () => {
  const view = renderRoute(<Register />, '/register?role=volunteer', '/register');
  expect(screen.getByRole('combobox')).toHaveTextContent(/volunteer/i);
  view.unmount();
  renderRoute(<Register />, '/register?role=admin', '/register');
  expect(screen.getByRole('combobox')).toHaveTextContent(/donor/i);
});

test('editing a donation requires a final review before the server write', async () => {
  mockAuth.user = { _id: 'donor', role: 'donor' };
  mockAuth.updateDonation = vi.fn().mockResolvedValue({ success: false, error: 'Controlled save failure' });
  mockAuth.getDonationById.mockResolvedValue({ donation: { ...donation,
    location: { address: { street: '12 Lane', city: 'Pune', state: 'MH', zipCode: '411001', country: 'India' } },
    safety: { dietary: 'vegetarian', storage: 'ambient', packaging: 'sealed', handlingAcknowledged: true }
  } });
  renderRoute(<CreateDonation />, '/donations/food/edit', '/donations/:id/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('dialog', { name: 'Review your donation' })).toBeInTheDocument();
  expect(mockAuth.updateDonation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and save donation' }));
  expect(await screen.findByText('Controlled save failure')).toBeInTheDocument();
  expect(mockAuth.updateDonation).toHaveBeenCalledTimes(1);
});

test('the login form reveals an authenticator code only when administrator sign-in is selected', async () => {
  mockAuth.login.mockResolvedValue({ success: false });
  renderRoute(<Login />);
  expect(screen.queryByLabelText(/^Authenticator code/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Administrator sign-in' }));
  fireEvent.change(screen.getByLabelText(/^Authenticator code/), { target: { value: '123456' } });
  fireEvent.change(screen.getByLabelText(/^Email or username/), { target: { value: 'operator@example.invalid' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }));
  await waitFor(() => expect(mockAuth.login).toHaveBeenCalledWith('operator@example.invalid', 'fixture-password', '123456'));
});

test('signup submits both identifiers when the user chooses a second sign-in option', async () => {
  mockAuth.register = vi.fn().mockResolvedValue({ success: false });
  renderRoute(<Register />);
  fireEvent.change(screen.getByLabelText(/^Email or username/), { target: { value: 'local-member' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add another sign-in option' }));
  fireEvent.change(screen.getByLabelText('Optional email address'), { target: { value: 'member@example.invalid' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'fixture-password' } });
  fireEvent.change(screen.getByLabelText(/^confirm password/i), { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(mockAuth.register).toHaveBeenCalledWith({
    username: 'local-member', email: 'member@example.invalid', password: 'fixture-password', role: 'donor'
  }));
});
