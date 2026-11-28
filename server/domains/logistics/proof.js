const { randomInt, createHmac, timingSafeEqual } = require('node:crypto');
const { refreshSecret } = require('../../config/security');
const { owns } = require('../donations/lifecycle');
const { HttpError } = require('../../utils/httpError');
const { operational } = require('./access');

const proofField = { pickup: 'pickupProof', deliver: 'deliveryProof' };
const maximumAttempts = 5;
const digest = (delivery, kind, code) => createHmac('sha256', refreshSecret)
  .update(`foodshare/handover/v1/${delivery._id}/${delivery.thread}/${kind}/${code}`).digest('hex');

async function issue(delivery, kind, actor, session) {
  if (!Object.hasOwn(proofField, kind)) throw new HttpError(400, 'Choose pickup or delivery proof');
  const holder = kind === 'pickup' ? delivery.donor : delivery.recipient;
  if (!owns(holder, actor)) throw new HttpError(403, 'Only the handover participant can issue this code');
  const permitted = kind === 'pickup' ? ['assigned'] : ['picked-up', 'in-transit'];
  if (!permitted.includes(delivery.status) || !await operational(delivery, session, true)) {
    throw new HttpError(409, 'This delivery is unavailable for confirmation');
  }
  const field = proofField[kind];
  const now = Date.now();
  if (delivery[field] && now - delivery[field].issuedAt < 30_000) throw new HttpError(429, 'Wait before issuing a replacement code');
  const code = String(randomInt(100_000_000)).padStart(8, '0');
  const expiresAt = new Date(Math.min(now + 10 * 60_000, +delivery.deadline,
    kind === 'pickup' ? +delivery.pickupEnd : Infinity));
  delivery[field] = { digest: digest(delivery, kind, code), expiresAt, issuedAt: new Date(now), attempts: 0 };
  await delivery.save({ session });
  return { code, expiresAt };
}

async function consume(delivery, kind, input, session) {
  if (typeof input !== 'string' || !/^\d{8}$/.test(input)) throw new HttpError(400, 'Provide an eight-digit confirmation code');
  const field = proofField[kind];
  const proof = delivery[field];
  if (!proof || proof.expiresAt <= new Date() || proof.attempts >= maximumAttempts) return false;
  if (!timingSafeEqual(Buffer.from(proof.digest, 'hex'), Buffer.from(digest(delivery, kind, input), 'hex'))) {
    proof.attempts += 1;
    await delivery.save({ session });
    return false;
  }
  delivery[field] = undefined;
  return true;
}

module.exports = { issue, consume };
