export function returnDestination(from) {
  const { pathname, search = '', hash = '' } = from || {};
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//') || ['/login', '/register'].includes(pathname)) return '/dashboard';
  return { pathname, search, hash };
}
