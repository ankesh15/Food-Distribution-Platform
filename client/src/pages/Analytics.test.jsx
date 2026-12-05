import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Analytics from './Analytics';
const auth = { user: { role: 'recipient' }, api: { get: vi.fn() } };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth, apiError: error => error.message }));
const metrics = { states: {}, total: 0, completionRate: null, successRate: null, fulfillmentRate: null, trend: [], categories: [], quantities: [], outstanding: [], regions: [], timing: {}, acceptedAssignments: 0 };
const data = { scope: 'your account', donations: metrics, deliveries: metrics, requests: metrics,
  matching: { generated: 0, accepted: 0, completed: 0, acceptedScore: null }, operational: null,
  definitions: { cohort: 'Created in UTC; current statuses.', units: 'Separate units.', recommendations: 'Versioned receipts.', travel: 'No historical GPS distance.' } };
beforeEach(() => { vi.clearAllMocks(); auth.user = { role: 'recipient' }; auth.api.get.mockResolvedValue({ data }); });
test('empty analytics keeps unavailable rates honest and never infers people fed', async () => {
  render(<Analytics />);
  expect(await screen.findByText('Created in UTC; current statuses. Separate units.')).toBeInTheDocument();
  expect(screen.getAllByText('No records in this period.').length).toBeGreaterThan(0);
  expect(screen.queryByText(/people fed/i)).not.toBeInTheDocument();
  expect(auth.api.get).toHaveBeenCalledWith('/analytics/summary', expect.objectContaining({ signal: expect.any(AbortSignal) }));
});
test('analytics propagates server errors and retries', async () => {
  auth.api.get.mockRejectedValueOnce(new Error('Controlled report failure'));
  render(<Analytics />);expect(await screen.findByRole('alert')).toHaveTextContent('Controlled report failure');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText('Created in UTC; current statuses. Separate units.');
});
test('volunteer analytics shows delivery contribution and no forecasting controls', async () => {
  auth.user = { role: 'volunteer' }; render(<Analytics />);
  expect(await screen.findByText('Accepted assignments')).toBeInTheDocument();
  expect(screen.queryByText('Planning forecasts')).not.toBeInTheDocument();
});
test('insufficient-data forecast is displayed as unavailable without fabricated values', async () => {
  auth.user = { role: 'donor' }; render(<Analytics />);
  await screen.findByText('Planning forecasts');
  auth.api.get.mockResolvedValueOnce({ data: { status: 'insufficient-data', reason: 'More complete history is required.', coverage: { days: 0, nonzeroDays: 0, observations: 0 } } });
  fireEvent.click(screen.getByRole('button', { name: 'Assess surplus forecast' }));
  expect(await screen.findByText('More complete history is required.')).toBeInTheDocument();
  await waitFor(() => expect(auth.api.get).toHaveBeenCalledWith('/analytics/forecast/surplus', expect.any(Object)));
  expect(screen.queryByText('Predicted next seven days (estimates)')).not.toBeInTheDocument();
});
