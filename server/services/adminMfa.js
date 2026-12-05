const { createHmac, timingSafeEqual } = require('node:crypto');

function readKeys(raw = '{}') {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let values;
  try { values = JSON.parse(raw); } catch { throw new Error('ADMIN_TOTP_KEYS must be a JSON object'); }
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('ADMIN_TOTP_KEYS must be a JSON object');
  return new Map(Object.entries(values).map(([email, value]) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof value !== 'string' || !/^[A-Z2-7]{32}$/.test(value)) {
      throw new Error('ADMIN_TOTP_KEYS entries must contain a lowercase account email and a 32-character Base32 key');
    }
    if (email !== email.toLowerCase()) throw new Error('ADMIN_TOTP_KEYS account emails must be lowercase');
    const bytes = [];
    let bits = 0, buffer = 0;
    for (const character of value) {
      buffer = (buffer << 5) | alphabet.indexOf(character);
      bits += 5;
      if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 255); }
    }
    return [email, Buffer.from(bytes)];
  }));
}
const keys = readKeys(process.env.ADMIN_TOTP_KEYS);
function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  return ((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
function verifyTotp(email, code, now = Date.now()) {
  const key = keys.get(email);
  if (!key || typeof code !== 'string' || !/^\d{6}$/.test(code)) return undefined;
  const current = Math.floor(now / 30000);
  const input = Buffer.from(code);
  return [current, current - 1, current + 1].find(step => timingSafeEqual(Buffer.from(codeAt(key, step)), input));
}
module.exports = { verifyTotp, hasAdminKey: email => keys.has(email), hasAdminKeys: () => keys.size > 0, codeAt };
