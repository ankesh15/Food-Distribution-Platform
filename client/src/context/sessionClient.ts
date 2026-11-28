import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { ApiErrorResponse, SessionResponse } from '../../../shared/contracts';
import { API_URL } from '../config';

type SessionMarker = string | null;
type SessionRequest = InternalAxiosRequestConfig & {
  _session?: SessionMarker;
  _access?: string;
  _retry?: boolean;
};

export const api = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' }
});

export const sessionKey = 'foodshareSession';
export const signedOut = 'signed-out';
export const sessionId = () => localStorage.getItem(sessionKey);

const sessionChanged = () => new Error('Your session changed. Please try again.');
const publicAuth = (request?: SessionRequest) =>
  /\/auth\/(login|register|refresh|logout|forgot-password|resend-verification|verify-email|reset-password)$/.test(
    request?.url || ''
  );
const csrfHeaders = (session: SessionMarker) => ({
  'X-FoodShare-CSRF': '1',
  ...(session && session !== signedOut ? { 'X-FoodShare-Session': session } : {})
});
const errorResponse = (error: unknown) =>
  error && typeof error === 'object' && 'response' in error
    ? (error as AxiosError<ApiErrorResponse>).response
    : undefined;

localStorage.removeItem('accessToken');
localStorage.removeItem('refreshToken');

let access: string | undefined;
let accessSession: string | undefined;
let refreshFlight: { expected: SessionMarker; promise: Promise<SessionResponse> } | undefined;

export const currentAccessToken = () => (accessSession === sessionId() ? access : undefined);

api.interceptors.request.use((config: SessionRequest) => {
  const session = sessionId();
  if (config.url?.startsWith('/auth/') && !['get', 'head'].includes(config.method || '')) {
    Object.assign(config.headers, csrfHeaders(session));
  }
  if (publicAuth(config)) return config;
  if (config._session !== undefined && config._session !== session) throw sessionChanged();
  config._session = session;
  config._access = currentAccessToken();
  if (config._access) config.headers.Authorization = `Bearer ${config._access}`;
  else delete config.headers.Authorization;
  return config;
});

export function clearAccessToken() {
  access = undefined;
  accessSession = undefined;
}

export function clearSession() {
  clearAccessToken();
  localStorage.setItem(sessionKey, signedOut);
  window.dispatchEvent(new Event('auth-expired'));
}

export function saveSession(data: SessionResponse) {
  access = data.accessToken;
  accessSession = data.sessionId;
  localStorage.setItem(sessionKey, data.sessionId);
  window.dispatchEvent(new Event('auth-token-changed'));
}

async function rotate(expected: SessionMarker): Promise<SessionResponse> {
  for (let attempt = 0; ; attempt += 1) {
    if (sessionId() !== expected) throw sessionChanged();
    try {
      const { data } = await axios.post<SessionResponse>(`${API_URL}/auth/refresh`, null, {
        withCredentials: true,
        timeout: 15000,
        headers: csrfHeaders(expected)
      });
      if (sessionId() !== expected) throw sessionChanged();
      saveSession(data);
      return data;
    } catch (error) {
      if (errorResponse(error)?.status !== 409 || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** attempt));
    }
  }
}

export function refreshSession(expected: SessionMarker): Promise<SessionResponse> {
  if (expected === signedOut) return Promise.reject(sessionChanged());
  if (refreshFlight?.expected === expected) return refreshFlight.promise;
  const run = () => rotate(expected);
  const flight = {
    expected,
    promise: (navigator.locks?.request
      ? navigator.locks.request('foodshare-cookie-refresh', run)
      : run()
    ).finally(() => {
      if (refreshFlight === flight) refreshFlight = undefined;
    })
  };
  refreshFlight = flight;
  return flight.promise;
}

api.interceptors.response.use(
  (response) => {
    const session = (response.config as SessionRequest | undefined)?._session;
    if (session !== undefined && session !== sessionId()) throw sessionChanged();
    return response;
  },
  async (error: AxiosError) => {
    const request = error.config as SessionRequest | undefined;
    if (error.response?.status !== 401 || !request || publicAuth(request) || request._retry)
      throw error;
    const expected = request._session === undefined ? sessionId() : request._session;
    if (expected !== sessionId()) throw sessionChanged();
    if (expected === signedOut || !expected) throw error;
    request._retry = true;
    const token = currentAccessToken();
    if (!token || request._access === token) {
      try {
        await refreshSession(expected);
      } catch (failure) {
        if (errorResponse(failure)?.status === 401 && sessionId() === expected) clearSession();
        throw failure;
      }
    }
    if (expected !== sessionId()) throw sessionChanged();
    return api(request);
  }
);

export const apiError = (error: unknown) => {
  const body = errorResponse(error)?.data;
  return body?.errors?.[0]?.msg || body?.message || 'Unable to reach the server. Please try again.';
};
