import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SafetyCases from './SafetyCases';
import Verification from './Verification';
import DonationDetail from './DonationDetail';

const auth = { user: {}, api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() },
  getDonationById: vi.fn(), claimDonation: vi.fn(), pickupDonation: vi.fn() };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth, apiError: error => error.message }));

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { role: 'recipient', _id: 'recipient' };
});

const renderPage = (page, path, pattern = path.split('?')[0]) =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={page} /></Routes></MemoryRouter>);

test('the rejection form carries the donation context and shows a failed submission', async () => {
  const id = '111111111111111111111111';
  auth.api.get.mockResolvedValue({ data: { incidents: [] } });
  auth.api.post.mockRejectedValueOnce(new Error('Only the claimant can reject this donation')).mockResolvedValueOnce({ data: {} });
  renderPage(<SafetyCases />, `/safety?donation=${id}&type=donation-rejection`);
  await screen.findByText('No reports in this status.');
  expect(screen.getByText(/stops pickup and distribution/)).toBeInTheDocument();
  expect(screen.getByLabelText(/Donation ID/)).toHaveValue(id);
  fireEvent.change(screen.getByLabelText(/What happened[?]/), { target: { value: 'Packaging arrived open.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
  expect(await screen.findByText('Only the claimant can reject this donation')).toBeInTheDocument();
  expect(screen.getByLabelText(/What happened[?]/)).toHaveValue('Packaging arrived open.');
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
  expect(await screen.findByText('Report recorded.')).toBeInTheDocument();
  expect(auth.api.post).toHaveBeenLastCalledWith('/incidents', expect.objectContaining({ type: 'donation-rejection', donationId: id }));
});

test('the donor can save a profile and upload private evidence in the designated slot', async () => {
  auth.user = { role: 'donor', _id: 'donor' };
  const record = { _id: 'verification', type: 'individual-donor', name: 'Test donor', status: 'pending', documents: [] };
  auth.api.get.mockResolvedValue({ data: { organization: null } });
  auth.api.put.mockResolvedValue({ data: { organization: record } });
  auth.api.post.mockResolvedValue({ data: { organization: { ...record, documents: [
    { slot: 'identity', documentId: 'proof', expiresAt: '2031-01-01T00:00:00Z' }
  ] } } });
  renderPage(<Verification />, '/verification');
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Profile type' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Individual donor'));
  fireEvent.change(screen.getByLabelText(/Donor name/), { target: { value: 'Test donor' } });
  fireEvent.change(screen.getByLabelText(/Contact email/), { target: { value: 'fixture@example.invalid' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
  expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
  expect(auth.api.put).toHaveBeenCalledWith('/organizations/me', expect.objectContaining({ type: 'individual-donor', name: 'Test donor' }));
  const file = new File(['synthetic'], 'evidence.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Upload identity'), { target: { files: [file] } });
  expect(await screen.findByRole('button', { name: 'Download identity' })).toBeInTheDocument();
  expect(auth.api.post.mock.calls[0][0]).toBe('/organizations/me/documents/identity');
});

test('a restricted donation warns the claimant and hides collection actions', async () => {
  auth.getDonationById.mockResolvedValue({ donation: {
    _id: 'food', title: 'Test donation', foodType: 'prepared', status: 'claimed', safetyRestricted: true,
    quantity: { amount: 2, unit: 'servings' }, claimedBy: { recipient: 'recipient' },
    location: { address: { city: 'Pune' } }
  } });
  renderPage(<DonationDetail />, '/donations/food', '/donations/:id');
  expect(await screen.findByText(/Do not hand over or distribute/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mark Picked Up' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Report a concern' })).toHaveAttribute('href', '/safety?donation=food');
});

test('the investigation form can resume an interrupted disposition', async () => {
  auth.user = { role: 'admin', _id: 'operator' };
  auth.api.get.mockResolvedValue({ data: { incidents: [
    { _id: 'report', status: 'open', type: 'food-safety', disposition: 'none', pendingAction: { status: 'investigating', disposition: 'hold' } }
  ] } });
  auth.api.patch.mockResolvedValue({ data: {} });
  renderPage(<SafetyCases />, '/safety');
  fireEvent.click(await screen.findByRole('button', { name: 'Resume action' }));
  await waitFor(() => expect(auth.api.patch).toHaveBeenCalledWith('/admin/incidents/report', { status: 'investigating', disposition: 'hold' }));
});
