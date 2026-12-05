const { randomBytes } = require('node:crypto');
const request = require('supertest');
const sharp = require('sharp');
const { Types } = require('mongoose');
const app = require('../index');
const runtime = require('./runtime');
const User = require('../models/User');
const Organization = require('../models/Organization');
const VerificationDocument = require('../models/VerificationDocument');
const Notification = require('../models/Notification');
const Donation = require('../models/Donation');
const Incident = require('../models/Incident');
const { authPost, adminCode, verifiedLogin } = require('./authFixtures');

const password = 'Only-for-local-tests-123';
const declaration = { dietary: 'vegetarian', storage: 'refrigerated', packaging: 'sealed', handlingAcknowledged: true };
let donor, recipient, other, admin, ngo, organizationDonor, image;
const bearer = actor => ({ Authorization: `Bearer ${actor.accessToken}` });

function dates() {
  const now = Date.now();
  return {
    preparationDate: new Date(now - 2 * 3_600_000).toISOString(),
    expiryDate: new Date(now + 3_600_000).toISOString(),
    pickupWindow: { startTime: new Date(now - 60_000).toISOString(), endTime: new Date(now + 35 * 60_000).toISOString() }
  };
}

const listing = overrides => ({
  title: 'Refrigerated test food', description: 'Synthetic donation in isolated development tests', foodType: 'prepared',
  quantity: { amount: 4, unit: 'servings' }, allergens: ['none'], safety: declaration, ...dates(),
  location: { address: { street: '1 Test Lane', city: 'Pune', state: 'MH', zipCode: '411001' } }, ...overrides
});

const organization = (type, extra = {}) => ({
  name: 'Synthetic organization', type, contact: { email: 'contact@example.invalid', phone: '+91 98765 43210' },
  registration: { number: 'SYNTHETIC', authority: 'Local fixture' }, serviceArea: 'Pune',
  representatives: [{ name: 'Synthetic Person', role: 'Coordinator' }], ...extra
});

const receiving = { storage: ['refrigerated'], categories: ['prepared'], maxQuantity: 4,
  unit: 'servings', vegetarianOnly: true, excludedAllergens: ['nuts'] };

const create = async (overrides = {}, actor = donor) =>
  (await request(app).post('/api/donations').set(bearer(actor)).send(listing(overrides)).expect(201)).body.donation;
const action = (donation, name, actor = recipient) =>
  request(app).post(`/api/donations/${donation._id}/${name}`).set(bearer(actor));
const profile = (actor, body) => request(app).put('/api/organizations/me').set(bearer(actor)).send(body);
const upload = (actor, slot, content = image, filename = 'evidence.png') =>
  request(app).post(`/api/organizations/me/documents/${slot}`).set(bearer(actor)).attach('document', content, filename);
const verify = (record, status, actor = admin, reason) =>
  request(app).patch(`/api/admin/organizations/${record._id}`).set(bearer(actor)).send({ status, reason });
const report = (actor, type, donation, extra) =>
  request(app).post('/api/incidents').set(bearer(actor)).send({ type, donationId: donation?._id, details: 'Reported from an isolated test.', ...extra });
const review = (incident, status, disposition, actor = admin, note = 'Operator confirmed the fixture action.') =>
  request(app).patch(`/api/admin/incidents/${incident._id}`).set(bearer(actor)).send({ status, disposition, note });

async function getAccount(name, role) {
  const email = `${name}@example.invalid`;
  await User.create({ email, password, role, isVerified: true, profile: { firstName: name, lastName: 'Test' } });
  return verifiedLogin(app, email, password);
}

async function approve(actor, type, extra) {
  const { body: { organization: record } } = await profile(actor, organization(type, extra)).expect(200);
  for (const slot of type === 'individual-donor' ? ['identity'] : ['registration', 'authorization']) await upload(actor, slot).expect(201);
  await verify(record, 'under-review').expect(200);
  return (await verify(record, 'verified').expect(200)).body.organization;
}

beforeAll(async () => {
  await runtime.open();
  [donor, recipient, other, ngo, organizationDonor] = [
    await getAccount('donor', 'donor'), await getAccount('recipient', 'recipient'), await getAccount('other', 'recipient'),
    await getAccount('ngo', 'recipient'), await getAccount('organization', 'donor')
  ];
  await User.create({ email: 'operator@example.com', password, role: 'admin', isVerified: true,
    profile: { firstName: 'Review', lastName: 'Test' } });
  admin = (await authPost(app, 'login').send({ email: 'operator@example.com', password, code: adminCode() }).expect(200)).body;
  image = await sharp({ create: { width: 32, height: 40, channels: 3, background: '#ddffdd' } }).png().toBuffer();
});
afterEach(() => {
  for (const key of ['FOODSHARE_REQUIRE_SAFETY_DECLARATIONS', 'FOODSHARE_REQUIRE_VERIFIED_DONORS', 'FOODSHARE_MAX_PREPARED_HOURS', 'FOODSHARE_VERIFICATION_DOCUMENT_KEY']) delete process.env[key];
  jest.restoreAllMocks();
});
afterAll(async () => { await app.shutdown(); await runtime.close(); });

test('validates real times, preparation and deadline ordering, handling flags and compromised packaging', async () => {
  const post = overrides => request(app).post('/api/donations').set(bearer(donor)).send(listing(overrides)).expect(400);
  await post({ expiryDate: '2099-02-29T12:00:00Z' });
  await post({ expiryDate: dates().preparationDate });
  await post({ pickupWindow: { ...dates().pickupWindow, endTime: new Date(Date.now() + 7_200_000).toISOString() } });
  await post({ safety: { ...declaration, handlingAcknowledged: 'true' } });
  await post({ safety: { ...declaration, packaging: 'compromised' } });
  await post({ safety: { ...declaration, hiddenStatus: 'verified' } });
  await post({ safety: undefined });
  process.env.FOODSHARE_MAX_PREPARED_HOURS = '2';
  await post({});
});

test('legacy individual pickup still works while strict mode and worker-free expiry block unsafe actions', async () => {
  const old = await create({ foodType: 'produce', safety: undefined });
  process.env.FOODSHARE_REQUIRE_SAFETY_DECLARATIONS = 'true';
  await action(old, 'claim').expect(409);
  delete process.env.FOODSHARE_REQUIRE_SAFETY_DECLARATIONS;
  await action(old, 'claim').expect(200);
  await action(old, 'pickup').expect(200);
  await action(old, 'complete').expect(200);

  const expired = await create({});
  await Donation.updateOne({ _id: expired._id }, { $set: { expiryDate: new Date(Date.now() - 50) } });
  await action(expired, 'claim').expect(409);
  const reserved = await create({});
  await action(reserved, 'claim').expect(200);
  await Donation.updateOne({ _id: reserved._id }, { $set: { expiryDate: new Date(Date.now() - 50) } });
  await action(reserved, 'pickup').expect(409);
});

test('organization review and downloads enforce scope, actual image content, live evidence and no self-verification', async () => {
  const invalidContact = organization('business', { contact: { email: 'contact@example' } });
  const invalid = await profile(organizationDonor, invalidContact).expect(400);
  expect(invalid.body.message).toBe('Provide valid contact email');
  const { body: { organization: saved } } = await profile(organizationDonor,
    organization('business', { owner: recipient.user._id, status: 'verified', documents: [{ slot: 'registration' }] })).expect(200);
  expect(saved).toMatchObject({ owner: organizationDonor.user._id, status: 'pending', documents: [] });
  await verify(saved, 'under-review', organizationDonor).expect(403);
  await verify(saved, 'verified').expect(409);
  await verify(saved, 'under-review').expect(409);
  await request(app).get('/api/admin/organizations').set(bearer(other)).expect(403);
  await upload(organizationDonor, 'registration', Buffer.from('<svg>malicious</svg>')).expect(400);
  await upload(organizationDonor, 'registration', Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
  process.env.FOODSHARE_VERIFICATION_DOCUMENT_KEY = randomBytes(32).toString('hex');
  const uploaded = (await upload(organizationDonor, 'registration').expect(201)).body.organization;
  const evidenceURL = ref => `/api/organizations/${saved._id}/documents/${ref.documentId}`;
  const evidence = uploaded.documents[0];
  const sealed = await VerificationDocument.findById(evidence.documentId).select('+bytes +encrypted');
  expect(sealed.encrypted).toBe(true);
  expect(Buffer.from(sealed.bytes).subarray(0, 2)).not.toEqual(Buffer.from([0xff, 0xd8]));
  await request(app).get(evidenceURL(evidence)).expect(401);
  await request(app).get(evidenceURL(evidence)).set(bearer(other)).expect(404);
  await request(app).get(evidenceURL(evidence)).set(bearer(organizationDonor))
    .expect('Cache-Control', 'private, no-store').expect('Content-Type', /image\/jpeg/).expect(200);
  await request(app).get(evidenceURL(evidence)).set(bearer(admin)).expect(200);
  await request(app).get(`/uploads/${evidence.documentId}.jpg`).expect(404);
  const replacement = (await upload(organizationDonor, 'registration').expect(201)).body.organization.documents[0];
  await request(app).get(evidenceURL(evidence)).set(bearer(admin)).expect(404);
  await upload(organizationDonor, 'authorization').expect(201);
  await verify(saved, 'under-review').expect(200);
  await profile(organizationDonor, organization('business', { name: 'Identity switch' })).expect(409);
  await upload(organizationDonor, 'registration').expect(409);
  await VerificationDocument.updateOne({ _id: replacement.documentId }, { $set: { expiresAt: new Date(Date.now() - 50) } });
  await request(app).get(evidenceURL(replacement)).set(bearer(admin)).expect(404);
  await verify(saved, 'verified').expect(409);
  await verify(saved, 'rejected').expect(400);
  await verify(saved, 'rejected', admin, 'Current registration evidence is needed.').expect(200);

  // Covers deny-by-default even if an account role was provisioned or changed outside the public API.
  const inherited = await Organization.create({ ...organization('business'), owner: admin.user._id });
  await verify(inherited, 'under-review').expect(403);
});

test('verified donor badge contains no evidence and review reopening blocks further handover', async () => {
  await request(app).post('/api/donations').set(bearer(organizationDonor)).send(listing()).expect(409);
  const record = await approve(organizationDonor, 'business');
  const donation = await create({}, organizationDonor);
  const publicView = (await request(app).get(`/api/donations/${donation._id}`).expect(200)).body.donation;
  expect(publicView.verifiedDonor).toEqual({ name: record.name, type: 'business' });
  expect(publicView.organization).toBeUndefined();
  expect(JSON.stringify(publicView)).not.toContain(record.contact.email);
  await action(donation, 'claim').expect(200);
  await verify(record, 'under-review', admin, 'Recheck the donor registration.').expect(200);
  await action(donation, 'pickup').expect(409);
  process.env.FOODSHARE_REQUIRE_VERIFIED_DONORS = 'true';
  await request(app).post('/api/donations').set(bearer(donor)).send(listing()).expect(409);
  const individual = await approve(donor, 'individual-donor');
  expect(individual.status).toBe('verified');
  const verifiedIndividualDonation = await create({});
  const individualView = (await request(app).get(`/api/donations/${verifiedIndividualDonation._id}`).expect(200)).body.donation;
  expect(individualView.verifiedDonor).toEqual({ type: 'individual-donor' });
});

test('recipient requirements are checked at claim and again when the food is handed over', async () => {
  const profileRecord = await approve(ngo, 'ngo', { receiving });
  for (const override of [
    { safety: { ...declaration, dietary: 'non-vegetarian' } },
    { safety: { ...declaration, storage: 'frozen' } },
    { quantity: { amount: 5, unit: 'servings' } },
    { quantity: { amount: 1, unit: 'items' } },
    { allergens: ['nuts'] }, { allergens: [] }, { foodType: 'dairy' }
  ]) await action(await create(override), 'claim', ngo).expect(409);

  const compatible = await create({});
  await action(compatible, 'claim', ngo).expect(200);
  await verify(profileRecord, 'under-review', admin, 'Review new receiving conditions.').expect(200);
  await action(compatible, 'pickup', ngo).expect(409);
  await verify(profileRecord, 'verified').expect(200);
  await action(compatible, 'pickup', ngo).expect(200);
  await action(compatible, 'complete', ngo).expect(200);
});

test('rejection is private, deduplicated and stops pickup, discovery, completion and unsafe disposal transitions', async () => {
  const donation = await create({});
  await action(donation, 'claim').expect(200);
  await report(other, 'donation-rejection', donation).expect(409);
  const responses = await Promise.all([report(recipient, 'donation-rejection', donation), report(recipient, 'donation-rejection', donation)]);
  expect(responses.map(result => result.status).sort()).toEqual([200, 201]);
  const { incident } = responses[0].body;
  expect(await Notification.countDocuments({ donationId: donation._id, title: 'Donation safety update' })).toBe(2);
  expect(await Incident.countDocuments({ donation: donation._id, type: 'donation-rejection' })).toBe(1);
  await action(donation, 'pickup').expect(409);
  await action(donation, 'complete').expect(409);
  await request(app).get(`/api/donations/${donation._id}`).expect(404);
  const restricted = (await request(app).get(`/api/donations/${donation._id}`).set(bearer(recipient)).expect(200)).body.donation;
  expect(restricted.safetyRestricted).toBe(true);
  expect(restricted.safetyHold).toBeUndefined();
  const found = (await request(app).get('/api/donations?status=claimed').expect(200)).body.donations;
  expect(found.some(donationView => donationView._id === donation._id)).toBe(false);
  await request(app).delete(`/api/admin/donations/${donation._id}`).set(bearer(admin)).expect(409);
  expect((await request(app).get('/api/incidents').set(bearer(other)).expect(200)).body.incidents).toEqual([]);
  await review(incident, 'investigating', 'hold', other).expect(403);
  await review(incident, 'resolved', 'hold').expect(409);
  await review(incident, 'investigating', 'hold').expect(200);
  await review(incident, 'investigating', 'disposed').expect(409);
  await review(incident, 'escalated', 'disposal-required').expect(200);
  await review(incident, 'resolved', 'disposed').expect(200);
  await review(incident, 'resolved', 'release').expect(409);
  const reportHistory = (await request(app).get('/api/incidents').set(bearer(recipient)).expect(200)).body.incidents[0];
  expect(reportHistory).toMatchObject({ status: 'resolved', disposition: 'disposed' });
  expect(reportHistory.investigation).toBeUndefined();
  expect((await Donation.findById(donation._id).select('+safetyHold')).safetyHold.disposition).toBe('disposed');
});

test('complaints, listing and abuse reports can be investigated with scoped holds and release', async () => {
  const donation = await create({});
  await report(other, 'food-safety', donation).expect(403);
  const safety = (await report(donor, 'food-safety', donation).expect(201)).body.incident;
  const moderation = (await report(other, 'inappropriate-listing', donation).expect(201)).body.incident;
  const abuse = (await report(other, 'abuse', null, { subjectId: admin.user._id }).expect(201)).body.incident;
  await report(other, 'abuse', null, { subjectId: new Types.ObjectId().toString() }).expect(400);
  await review(abuse, 'investigating', 'none').expect(403);
  await review(safety, 'investigating', 'hold').expect(200);
  await review(moderation, 'investigating', 'hold').expect(409);
  await action(donation, 'claim').expect(409);
  await review(safety, 'resolved', 'release').expect(200);
  await action(donation, 'claim').expect(200);
  await request(app).get('/api/admin/organizations?page=1&page=2').set(bearer(admin)).expect(400);
  await request(app).get('/api/admin/incidents?limit=1&limit=2').set(bearer(admin)).expect(400);
  await request(app).get('/api/incidents?status=open&status=resolved').set(bearer(other)).expect(400);
  const queue = (await request(app).get('/api/admin/incidents?status=resolved&limit=1').set(bearer(admin)).expect(200)).body;
  expect(queue.incidents).toHaveLength(1);
  expect(queue.incidents[0].investigation.length).toBeGreaterThan(0);
});

test('a standalone rejection can be retried after the incident insert fails without reopening a later release', async () => {
  const donation = await create({});
  await action(donation, 'claim').expect(200);
  const insert = jest.spyOn(Incident, 'updateOne').mockRejectedValueOnce(new Error('fixture write failure'));
  await report(recipient, 'donation-rejection', donation).expect(500);
  insert.mockRestore();
  await action(donation, 'pickup').expect(409);
  const incident = (await report(recipient, 'donation-rejection', donation).expect(201)).body.incident;
  await review(incident, 'investigating', 'hold').expect(200);
  await review(incident, 'resolved', 'release').expect(200);
  await report(recipient, 'donation-rejection', donation).expect(200);
  await action(donation, 'pickup').expect(200);
});

test('an unfinished administrative disposition can be resumed without a duplicate hold or alert', async () => {
  const donation = await create({});
  const incident = (await report(donor, 'food-safety', donation).expect(201)).body.incident;
  const finalize = jest.spyOn(Incident, 'findOneAndUpdate').mockImplementationOnce(() => ({
    select: () => Promise.reject(new Error('fixture write failure'))
  }));
  await review(incident, 'investigating', 'hold').expect(500);
  finalize.mockRestore();
  await action(donation, 'claim').expect(409);
  const pending = await Incident.findById(incident._id).select('+pendingAction');
  expect(pending.pendingAction.disposition).toBe('hold');
  await review(incident, 'investigating', 'disposal-required').expect(409);
  await review(incident, 'investigating', 'hold').expect(200);
  expect((await Donation.findById(donation._id).select('+safetyRevision')).safetyRevision).toBe(1);
  expect(await Notification.countDocuments({ donationId: donation._id, title: 'Donation safety update' })).toBe(1);
  expect((await Incident.findById(incident._id).select('+pendingAction')).pendingAction).toBeUndefined();
});
