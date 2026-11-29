import { vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';
import { api, AuthProvider, useAuth, currentAccessToken } from './AuthContext';

vi.mock('axios', () => {
  const client = vi.fn(config => Promise.resolve({ config, data: { ok: true } }));
  client.post = vi.fn();
  client.interceptors = { request: { use: vi.fn() }, response: { use: vi.fn() } };
  return { default: { create: vi.fn(() => client), post: vi.fn() } };
});
const rejectResponse = api.interceptors.response.use.mock.calls[0][1];
const authorizeRequest = api.interceptors.request.use.mock.calls[0][0];
const marker = 'fixture-session';
const restored = { sessionId: marker, accessToken: 'memory-access', user: { profile: { firstName: 'Restored Account' } } };
beforeEach(() => { localStorage.clear(); axios.post.mockReset(); api.mockClear(); api.post.mockReset(); });
const unauthorized = (url, retry = false) => ({ config: { url, headers: {}, _retry: retry }, response: { status: 401 } });

test('incorrect credentials and repeated 401s never trigger refresh', async () => {
  localStorage.setItem('foodshareSession', marker);
  await expect(rejectResponse(unauthorized('/auth/login'))).rejects.toBeDefined();
  await expect(rejectResponse(unauthorized('/users/profile', true))).rejects.toBeDefined();
  expect(axios.post).not.toHaveBeenCalled();
});
test('concurrent unauthorized requests use one cookie refresh and hold access in memory', async () => {
  localStorage.setItem('foodshareSession', marker);
  let finish;
  axios.post.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const requests = ['/users/profile', '/users/summary'].map(url => {
    const error = unauthorized(url);
    authorizeRequest(error.config);
    return rejectResponse(error);
  });
  finish({ data: restored });
  await Promise.all(requests);
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post).toHaveBeenCalledWith('/api/auth/refresh', null, expect.objectContaining({
    withCredentials: true, headers: { 'X-FoodShare-CSRF': '1', 'X-FoodShare-Session': marker }
  }));
  expect(api).toHaveBeenCalledTimes(2);
  expect(authorizeRequest({ headers: {} }).headers.Authorization).toBe('Bearer memory-access');
  expect(currentAccessToken()).toBe('memory-access');
  expect(localStorage.getItem('refreshToken')).toBeNull();
  expect(localStorage.getItem('accessToken')).toBeNull();
});
test('a rejected refresh signs out and a network error leaves the session recoverable', async () => {
  localStorage.setItem('foodshareSession', 'network-fixture');
  const error = unauthorized('/users/profile');
  authorizeRequest(error.config);
  axios.post.mockRejectedValueOnce(new Error('Network unavailable')).mockRejectedValueOnce({ response: { status: 401 } });
  await expect(rejectResponse(error)).rejects.toThrow('Network unavailable');
  expect(localStorage.getItem('foodshareSession')).toBe('network-fixture');
  await expect(rejectResponse(unauthorized('/users/profile'))).rejects.toBeDefined();
  expect(localStorage.getItem('foodshareSession')).toBe('signed-out');
});
test('an old account request is never replayed under another account', async () => {
  localStorage.setItem('foodshareSession', 'old-account');
  const error = unauthorized('/donations/fixture/claim');
  authorizeRequest(error.config);
  localStorage.setItem('foodshareSession', 'new-account');
  await expect(rejectResponse(error)).rejects.toThrow('Your session changed');
  expect(api).not.toHaveBeenCalled();
  expect(axios.post).not.toHaveBeenCalled();
});
test('a tab retries a refresh conflict without clearing the active session', async () => {
  localStorage.setItem('foodshareSession', 'peer-fixture');
  const error = unauthorized('/users/profile');
  authorizeRequest(error.config);
  axios.post.mockRejectedValueOnce({ response: { status: 409 } })
    .mockResolvedValueOnce({ data: { ...restored, sessionId: 'peer-fixture' } });
  await rejectResponse(error);
  expect(axios.post).toHaveBeenCalledTimes(2);
  expect(localStorage.getItem('foodshareSession')).toBe('peer-fixture');
});
function SessionProbe() {
  const { user, loading, sessionError, sessionNotice, verifySession, logout } = useAuth();
  return <>
    <output>{user?.profile.firstName || (loading ? 'Restoring' : 'Signed out')}</output>
    {sessionError && <p>{sessionError}</p>}
    {sessionNotice && <p>{sessionNotice}</p>}
    <button onClick={verifySession}>Retry</button><button onClick={() => logout()}>Logout</button>
  </>;
}
test('saved session recovers from a temporary error and sign-out propagates across tabs', async () => {
  localStorage.setItem('foodshareSession', marker);
  axios.post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: restored });
  render(<React.StrictMode><AuthProvider><SessionProbe /></AuthProvider></React.StrictMode>);
  await screen.findByText(/Unable to reach the server/);
  expect(axios.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText('Restored Account');
  act(() => {
    localStorage.setItem('foodshareSession', 'signed-out');
    window.dispatchEvent(new StorageEvent('storage', { key: 'foodshareSession' }));
  });
  expect(screen.getByText('Signed out')).toBeInTheDocument();
  expect(currentAccessToken()).toBeUndefined();
});
test('offline logout clears memory and reports unconfirmed revocation', async () => {
  localStorage.setItem('foodshareSession', marker);
  axios.post.mockResolvedValueOnce({ data: restored });
  api.post.mockRejectedValueOnce(new Error('offline'));
  render(<AuthProvider><SessionProbe /></AuthProvider>);
  await screen.findByText('Restored Account');
  fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
  await screen.findByText(/server could not confirm/);
  expect(screen.getByText('Signed out')).toBeInTheDocument();
  expect(currentAccessToken()).toBeUndefined();
});

function SignupProbe() {
  const { register, user } = useAuth();
  return <>
    <output>{user?.username || 'No account'}</output>
    <button onClick={() => register({ username: 'new-member', password: 'fixture-password', role: 'recipient' })}>Register fixture</button>
  </>;
}

test('signup uses the new device session and keeps credentials in memory', async () => {
  localStorage.setItem('foodshareSession', 'signed-out');
  api.post.mockResolvedValueOnce({ status: 201, data: {
    ...restored, user: { username: 'new-member', isVerified: false }
  } });
  render(<AuthProvider><SignupProbe /></AuthProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Register fixture' }));
  await screen.findByText('new-member');
  expect(currentAccessToken()).toBe(restored.accessToken);
  expect(localStorage.getItem('foodshareSession')).toBe(restored.sessionId);
  expect(localStorage.getItem('accessToken')).toBeNull();
});
