const test = import.meta.env.MODE === 'test';

export const API_URL = (
  test ? '/api' : import.meta.env.VITE_API_URL || __LEGACY_API_URL__ || '/api'
).replace(/\/$/, '');
const apiOrigin = new URL(API_URL, window.location.origin).origin;
export const SOCKET_URL =
  (test ? '' : import.meta.env.VITE_SOCKET_URL || __LEGACY_SOCKET_URL__) || apiOrigin;
export const assetUrl = (path: string | undefined): string | undefined =>
  path?.startsWith('/uploads/') ? `${apiOrigin}${path}` : path;
