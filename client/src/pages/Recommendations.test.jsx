import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Recommendations from './Recommendations';
const api = { get: vi.fn(), put: vi.fn(), post: vi.fn() };
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ api }), apiError: error => error.message }));
beforeEach(() => vi.resetAllMocks());
test('matching requires provider consent and explains an unavailable routing service', async () => {
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('preferences') ?
    { preferences: { origin: [1, 2], capacity: { amount: 4, unit: 'servings' }, storage: ['ambient'],
      categories: [], excludedAllergens: [], radiusMiles: 10, maxTravelMinutes: 30, handlingMinutes: 5,
      vegetarianOnly: false, routeConsent: false } } : { recommendations: [], unavailable: 'routing-not-configured' } }));
  api.put.mockResolvedValue({});
  render(<MemoryRouter><Recommendations /></MemoryRouter>);
  const button = await screen.findByRole('button', { name: 'Save and find matches' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Allow the configured road provider/));
  expect(button).toBeEnabled();
  fireEvent.submit(screen.getByRole('form', { name: 'Collection requirements' }));
  expect(await screen.findByText(/Road routing is unavailable/)).toBeInTheDocument();
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/matching/preferences', expect.objectContaining({ routeConsent: true })));
});
