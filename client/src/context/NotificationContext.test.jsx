import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotificationProvider } from './NotificationContext';
import Notifications from '../pages/Notifications';

const mockApi = { get: vi.fn(), patch: vi.fn() };
const mockUser = { _id: 'fixture-account' };
const mockHandlers = {};
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: mockUser, api: mockApi }), apiError: error => error.message }));
vi.mock('socket.io-client', () => ({
  io: () => ({
    on: (name, handle) => { mockHandlers[name] = handle; },
    off: name => { delete mockHandlers[name]; },
    connect: () => mockHandlers.connect?.(),
    disconnect: () => mockHandlers.disconnect?.('io client disconnect')
  })
}));

test('inbox pages retain the unread count, deduplicate socket updates and link to a request', async () => {
  const makeNotice = (_id, title) => ({ _id, title, message: 'Fixture text', createdAt: new Date().toISOString(), read: false });
  const older = { ...makeNotice('older-record', 'Older request'), requestId: 'fixture-request' };
  mockApi.get.mockImplementation((path, { params }) => Promise.resolve({ data: {
    notifications: params.page === 2 ? [older] : [makeNotice('latest-record', 'Newest notice')],
    totalPages: 2,
    unreadCount: 101
  } }));
  mockApi.patch.mockResolvedValue({});
  render(<MemoryRouter initialEntries={['/notifications']}><NotificationProvider><Routes>
    <Route path="/notifications" element={<Notifications />} />
    <Route path="/requests" element={<h1>Target request</h1>} />
  </Routes></NotificationProvider></MemoryRouter>);
  await screen.findByText('Newest notice');
  expect(mockApi.get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
  await screen.findByText('Older request');
  const event = makeNotice('live-record', 'Live update');
  act(() => { mockHandlers.notification(event); mockHandlers.notification(event); });
  expect(screen.getAllByText('Live update')).toHaveLength(1);
  await waitFor(() => expect(mockApi.get).toHaveBeenCalledTimes(3));
  await screen.findByText(/101 unread/);
  const link = await screen.findByRole('link', { name: 'View request' });
  expect(link).toHaveAttribute('href', '/requests?request=fixture-request');
  fireEvent.click(link);
  await screen.findByRole('heading', { name: 'Target request' });
  expect(mockApi.patch).toHaveBeenCalledWith('/notifications/older-record/read');
});
