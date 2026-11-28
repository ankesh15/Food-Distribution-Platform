const production = process.env.NODE_ENV === 'production';
const rawOrigins = process.env.CLIENT_URL || (production ? '' : 'http://localhost:3000');
const origins = [...new Set(rawOrigins.split(',').map(origin => origin.trim()).filter(Boolean))];

if (!origins.length || origins.some(origin => {
  try {
    const parsed = new URL(origin);
    return origin.includes('*') || parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol) ||
      (production && parsed.protocol !== 'https:');
  } catch { return true; }
})) throw new Error('CLIENT_URL must contain exact origins with no paths or trailing slash. Production requires HTTPS.');

const sameSite = (process.env.REFRESH_COOKIE_SAME_SITE || 'lax').toLowerCase();
if (!['lax', 'strict', 'none'].includes(sameSite) || (!production && sameSite === 'none')) {
  throw new Error('REFRESH_COOKIE_SAME_SITE must be lax or strict, or none in HTTPS production');
}
const refreshCookie = production ? '__Host-foodshare-refresh' : 'foodshare-refresh';
const cookieOptions = { httpOnly: true, secure: production, sameSite, path: '/' };
function cookieRequest(req, res, next) {
  if (!origins.includes(req.get('Origin')) || req.get('X-FoodShare-CSRF') !== '1') {
    return res.status(403).json({ message: 'Request origin or CSRF header rejected' });
  }
  next();
}
function readRefreshCookie(req) {
  const values = (req.headers.cookie || '').split(';').map(part => part.trim()).filter(part => part.startsWith(refreshCookie + '='));
  if (values.length !== 1) return undefined;
  const token = values[0].slice(refreshCookie.length + 1);
  return token.length <= 1024 && /^[A-Za-z0-9_.-]+$/.test(token) ? token : undefined;
}
module.exports = { origins, cookieRequest, refreshCookie, cookieOptions, readRefreshCookie };
