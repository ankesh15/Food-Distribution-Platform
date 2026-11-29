// Explicit operator-only bootstrap. Existing accounts are never promoted or overwritten.
if (!['test', 'production'].includes(process.env.NODE_ENV)) require('dotenv').config();
require('../server/config/runtime').loadSecrets();
const mongoose = require('mongoose');
const readline = require('readline/promises');
const User = require('../server/models/User');
const { hasAdminKey, hasAdminKeys } = require('../server/services/adminMfa');
function passwordPrompt() {
  if (!process.stdin.isTTY) throw new Error('Run this command in an interactive terminal');
  process.stdout.write('New admin password (8–72 bytes, hidden): ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      process.stdin.removeListener('data', receive);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error); else resolve(value);
    };
    const receive = chunk => {
      for (const character of chunk.toString()) {
        if (character === '\u0003') return finish(new Error('Cancelled'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1);
        else if (character >= ' ') value += character;
      }
    };
    process.stdin.on('data', receive);
  });
}
(async () => {
  if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI before creating an administrator');
  if (process.argv.includes('--check-config')) {
    if (!/^mongodb(\+srv)?:\/\//.test(process.env.MONGODB_URI) || !hasAdminKeys()) throw new Error('Database URI and enrolled MFA keys are required');
    console.log('Administrator configuration files loaded; no database connection or write performed.');
    return;
  }
  const enrolling = process.argv.includes('--enroll-existing');
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const email = (await prompt.question('Admin email: ')).trim().toLowerCase();
  const firstName = enrolling ? undefined : (await prompt.question('First name: ')).trim();
  const lastName = enrolling ? undefined : (await prompt.question('Last name: ')).trim();
  prompt.close();
  if (!hasAdminKey(email)) throw new Error('Configure this account in ADMIN_TOTP_KEYS before provisioning it');
  const password = enrolling ? undefined : await passwordPrompt();
  if (!enrolling && (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72)) throw new Error('Use at least 8 characters and at most 72 UTF-8 bytes');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await User.init();
  if (enrolling) {
    const result = await User.updateOne({ email, role: 'admin', isActive: true }, {
      $set: { isVerified: true }, $unset: { adminTotpStep: 1, refreshToken: 1 }, $inc: { tokenVersion: 1, __v: 1 }
    });
    if (!result.matchedCount) throw new Error('No active administrator exists for this email');
    console.log('Existing administrator enrolled. Prior sessions were invalidated.');
    return;
  }
  if (await User.exists({ email })) throw new Error('An account with this email already exists. No changes made.');
  await User.create({ email, password, role: 'admin', isVerified: true, profile: { firstName, lastName } });
  console.log('Administrator created. Sign in through the application.');
})().catch(error => { console.error(error.name === 'MongoServerError' ? 'Database operation failed' : error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
