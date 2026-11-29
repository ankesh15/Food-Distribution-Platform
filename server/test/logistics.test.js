const request = require('supertest');
const mongoose = require('mongoose');
const sharp = require('sharp');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const app = require('../index');
const User = require('../models/User');
const Delivery = require('../models/Delivery');
const Event = require('../models/DeliveryEvent');
const Donation = require('../models/Donation');
const Incident = require('../models/Incident');
const Location = require('../models/DeliveryLocation');
const { expireUnavailable } = require('../domains/logistics/workflow');
const { authPost, adminCode, verifiedLogin } = require('./authFixtures');

let replica, donor, recipient, first, second, outsider, admin, alternateRecipient;
const password = 'Only-in-isolated-test-456';
const headers = actor => ({ Authorization: `Bearer ${actor.accessToken}` });
const api = (method, path, actor) => request(app)[method](`/api${path}`).set(headers(actor));
const post = (path, actor, body = {}) => api('post', path, actor).send(body);
const perform = (delivery, action, actor, body) => post(`/deliveries/${delivery._id}/actions/${action}`, actor, body);
const proof = (delivery, kind, actor) => post(`/deliveries/${delivery._id}/proof/${kind}`, actor);
const read = (delivery, actor, suffix = '') => api('get', `/deliveries/${delivery._id}${suffix}`, actor);

async function account(name, role) {
  const email = role === 'admin' ? 'operator@example.com' : `${name}@example.invalid`;
  if (role === 'admin') {
    await User.create({ email, password, role, isVerified: true, profile: { firstName: name, lastName: 'Test' } });
    return (await authPost(app, 'login').send({ email, password, code: adminCode() }).expect(200)).body;
  }
  const username = name === 'first' ? undefined : name;
  return (await authPost(app, 'register').send({ ...(username ? { username } : { email }), password, role, firstName: name, lastName: 'Test' }).expect(201)).body;
}

function preferences(overrides = {}) {
  return {
    transportation: 'car', capacity: { amount: 12, unit: 'servings' }, radiusMiles: 12, serviceCity: 'Pune',
    serviceCenter: [73.85, 18.52], storage: ['refrigerated'],
    availability: [{ start: new Date(Date.now() - 1_800_000).toISOString(), end: new Date(Date.now() + 7_200_000).toISOString() }],
    ...overrides
  };
}

async function approve(actor, name) {
  const { body: { organization } } = await api('put', '/organizations/me', actor).send({
    type: 'individual-volunteer', name, contact: { email: `${name}@example.invalid` }, status: 'verified'
  }).expect(200);
  expect(organization.status).toBe('pending');
  const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'blue' } }).png().toBuffer();
  await api('post', '/organizations/me/documents/identity', actor).attach('document', image, 'synthetic.png').expect(201);
  const path = `/admin/organizations/${organization._id}`;
  await api('patch', path, actor).send({ status: 'under-review' }).expect(403);
  await api('patch', path, admin).send({ status: 'under-review' }).expect(200);
  await api('patch', path, admin).send({ status: 'verified' }).expect(200);
  return organization;
}

async function newDonation(overrides = {}, claimant = recipient) {
  const now = Date.now();
  const { body: { donation } } = await post('/donations', donor, {
    title: 'Refrigerated transport test', description: 'Synthetic prepared food listing', foodType: 'prepared',
    quantity: { amount: 4, unit: 'servings' }, preparationDate: new Date(now - 3_600_000),
    expiryDate: new Date(now + 3_600_000),
    pickupWindow: { startTime: new Date(now - 60_000), endTime: new Date(now + 1_800_000) },
    location: { address: { street: '1 Fixture Road', city: 'Pune', state: 'MH', zipCode: '411001', country: 'India' },
      coordinates: { type: 'Point', coordinates: [73.85, 18.52] } },
    safety: { dietary: 'vegetarian', storage: 'refrigerated', packaging: 'sealed', handlingAcknowledged: true },
    ...overrides
  }).expect(201);
  await post(`/donations/${donation._id}/claim`, claimant).expect(200);
  return donation;
}

const destination = { street: '2 Private Fixture Street', city: 'Pune', state: 'MH', country: 'India', coordinates: [73.87, 18.53] };
async function newDelivery(overrides, claimant = recipient) {
  const donation = await newDonation(overrides, claimant);
  const { body: { delivery } } = await post('/deliveries', claimant, { donationId: donation._id, destination }).expect(201);
  return delivery;
}

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: '8.2.6', downloadDir: '/tmp/food-mongo-binaries' },
    replSet: { count: 1, dbName: 'foodshare_logistics_test' }
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  [donor, recipient, first, second, outsider, admin, alternateRecipient] = [
    await account('donor', 'donor'), await account('recipient', 'recipient'), await account('first', 'volunteer'),
    await account('second', 'volunteer'), await account('outsider', 'volunteer'), await account('operator', 'admin'),
    await account('alternate-recipient', 'recipient')
  ];
  await approve(first, 'first');
  await approve(second, 'second');
  await api('put', '/deliveries/volunteer/profile', first).send(preferences()).expect(200);
  await api('put', '/deliveries/volunteer/profile', second).send(preferences()).expect(200);
});
afterEach(() => { delete process.env.FOODSHARE_OSRM_URL; jest.restoreAllMocks(); });
afterAll(async () => { await app.shutdown(); await replica?.stop(); });

test('volunteers use a separate role and need reviewed identity evidence and valid availability', async () => {
  expect(first.user.role).toBe('volunteer');
  await authPost(app, 'register').send({ email: 'fake@example.invalid', password, role: 'admin', firstName: 'A', lastName: 'B' }).expect(400);
  await api('put', '/users/profile', outsider).send({ role: 'admin' }).expect(200);
  expect((await User.findById(outsider.user._id)).role).toBe('volunteer');
  await api('get', '/deliveries/volunteer/profile', donor).expect(403);
  await api('get', '/deliveries/recommendations', outsider).expect(403);
  await api('put', '/deliveries/volunteer/profile', outsider).send(preferences({ serviceCenter: [400, 0] })).expect(400);
  const window = preferences().availability[0];
  await api('put', '/deliveries/volunteer/profile', outsider)
    .send(preferences({ availability: [window, window] })).expect(400);
});

test('recommendations match radius, availability, storage and capacity without private locations', async () => {
  const eligible = await newDelivery();
  const tooHeavy = await newDelivery({ quantity: { amount: 20, unit: 'servings' } });
  const distant = await newDelivery({ location: { address: { street: '4 Fixture Rd', city: 'Mumbai', state: 'MH', zipCode: '00001' },
    coordinates: { type: 'Point', coordinates: [72.87, 19.07] } } });
  const recommendations = (await api('get', '/deliveries/recommendations', first).expect(200)).body.tasks;
  expect(recommendations.map(task => task._id)).toContain(eligible._id);
  expect(recommendations.map(task => task._id)).not.toContain(tooHeavy._id);
  expect(recommendations.map(task => task._id)).not.toContain(distant._id);
  expect(recommendations.find(task => task._id === eligible._id)).not.toHaveProperty('pickup');
  expect(JSON.stringify(recommendations)).not.toContain(destination.street);
  await perform(eligible, 'decline', first).expect(200);
  expect((await api('get', '/deliveries/recommendations', first).expect(200)).body.tasks.map(task => task._id)).not.toContain(eligible._id);
  await perform(eligible, 'accept', first).expect(409);
  await perform(eligible, 'accept', outsider).expect(403);
  await perform(eligible, 'cancel', recipient, { reason: 'Test setup' }).expect(200);
});

test('concurrent acceptance chooses one volunteer and caps each volunteer at one active assignment', async () => {
  const primary = await newDelivery();
  const alternative = await newDelivery();
  const results = await Promise.all([perform(primary, 'accept', first), perform(primary, 'accept', second)]);
  expect(results.map(result => result.status).sort()).toEqual([200, 409]);
  const chosen = results[0].status === 200 ? first : second;
  const other = chosen === first ? second : first;
  await perform(alternative, 'accept', chosen).expect(409);
  await perform(alternative, 'accept', other).expect(200);
  expect(await Event.countDocuments({ delivery: primary._id, action: 'accept' })).toBe(1);
  await post(`/donations/${primary.donation}/pickup`, recipient).expect(409);
  expect((await api('get', `/donations/${primary.donation}`, recipient).expect(200)).body.donation.deliveryId).toBe(primary._id);
  expect((await request(app).get(`/api/donations/${primary.donation}`).expect(200)).body.donation.deliveryId).toBeUndefined();
  await perform(primary, 'reassign', recipient, { reason: 'Volunteer requested reassignment' }).expect(200);
  await read(primary, chosen).expect(404);
  await perform(alternative, 'cancel', donor, { reason: 'Recipient will collect' }).expect(200);
  await perform(primary, 'accept', other).expect(200);
  await perform(primary, 'cancel', recipient, { reason: 'Recipient will collect' }).expect(200);
  await post(`/donations/${primary.donation}/pickup`, recipient).expect(200);
  await post(`/donations/${primary.donation}/complete`, recipient).expect(200);
});

test('handover codes are scoped, short-lived, attempt-limited and single-use', async () => {
  const delivery = await newDelivery();
  await perform(delivery, 'accept', first).expect(200);
  await perform(delivery, 'transit', first).expect(409);
  await proof(delivery, 'pickup', recipient).expect(403);
  await proof(delivery, 'pickup', first).expect(403);
  const initial = (await proof(delivery, 'pickup', donor).expect(201)).body;
  const stored = await Delivery.findById(delivery._id).select('+pickupProof');
  expect(stored.pickupProof.digest).toHaveLength(64);
  expect(stored.pickupProof.digest).not.toBe(initial.code);
  expect(JSON.stringify((await read(delivery, first).expect(200)).body)).not.toContain('pickupProof');
  await Delivery.updateOne({ _id: delivery._id }, { $set: { 'pickupProof.expiresAt': new Date(Date.now() - 500),
    'pickupProof.issuedAt': new Date(Date.now() - 60_000) } });
  await perform(delivery, 'pickup', first, { code: initial.code }).expect(400);
  const replacement = (await proof(delivery, 'pickup', donor).expect(201)).body.code;
  const incorrect = replacement === '00000000' ? '11111111' : '00000000';
  for (let i = 0; i < 5; i += 1) await perform(delivery, 'pickup', first, { code: incorrect }).expect(400);
  await perform(delivery, 'pickup', first, { code: replacement }).expect(400);
  await Delivery.updateOne({ _id: delivery._id }, { $set: { 'pickupProof.issuedAt': new Date(Date.now() - 60_000) } });
  const pickup = (await proof(delivery, 'pickup', donor).expect(201)).body.code;
  await perform(delivery, 'pickup', first, { code: pickup }).expect(200);
  await perform(delivery, 'pickup', first, { code: pickup }).expect(409);
  await perform(delivery, 'transit', first).expect(200);
  const code = (await proof(delivery, 'deliver', recipient).expect(201)).body.code;
  await perform(delivery, 'deliver', first, { code }).expect(200);
  await perform(delivery, 'deliver', first, { code }).expect(409);
  expect((await Donation.findById(delivery.donation)).status).toBe('completed');
  expect((await api('get', '/deliveries?status=delivered', first).expect(200)).body.deliveries.map(item => item._id)).toContain(delivery._id);
});

test('only current members can track, latest fixes expire, and consent is bound to the device', async () => {
  const delivery = await newDelivery();
  await perform(delivery, 'accept', first).expect(200);
  const tracked = `/deliveries/${delivery._id}/tracking`;
  const secondDevice = await verifiedLogin(app, 'first@example.invalid', password);
  await api('get', tracked, outsider).expect(404);
  await api('get', tracked, admin).expect(404);
  await api('put', tracked + '/consent', donor).send({ enabled: true }).expect(403);
  const answer = await api('put', tracked + '/consent', first).send({ enabled: true }).expect(200);
  const consentId = answer.body.consentId;
  const coords = { consentId, coordinates: [73.852, 18.524], accuracy: 25, capturedAt: new Date().toISOString() };
  await api('put', tracked, secondDevice).send(coords).expect(403);
  await api('put', tracked, first).send({ ...coords, capturedAt: new Date(Date.now() - 120_000).toISOString() }).expect(400);
  const event = jest.spyOn(app.get('io'), 'to');
  await api('put', tracked, first).send(coords).expect(204);
  expect(event).toHaveBeenCalledWith(expect.arrayContaining([donor, recipient, first].map(actor => `user-${actor.user._id}`)));
  expect((await api('get', tracked, recipient).expect(200)).body.location.coordinates).toEqual(coords.coordinates);
  await Location.updateOne({ delivery: delivery._id }, { $set: { expiresAt: new Date(Date.now() - 1) } });
  expect((await api('get', tracked, recipient).expect(200)).body.location).toBeNull();
  await api('put', tracked + '/consent', first).send({ enabled: false, consentId }).expect(200);
  expect(await Location.countDocuments({ delivery: delivery._id })).toBe(0);
  await api('put', tracked, first).send(coords).expect(403);
  await perform(delivery, 'fail', first, { reason: 'Unable to reach pickup' }).expect(200);
  expect((await api('get', tracked, recipient).expect(200)).body.available).toBe(false);
  await perform(delivery, 'cancel', recipient, { reason: 'Will collect directly' }).expect(200);
});

test('routing uses the configured provider and is scoped to active participants', async () => {
  const delivery = await newDelivery();
  await perform(delivery, 'accept', second).expect(200);
  expect((await read(delivery, donor, '/route').expect(200)).body.reason).toBe('routing-not-configured');
  process.env.FOODSHARE_OSRM_URL = 'https://routing.example.invalid/osrm';
  const coordinates = [[73.85, 18.52], [73.87, 18.53]];
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { type: 'LineString', coordinates } }]
  })));
  await read(delivery, outsider, '/route').expect(404);
  expect(fetch).not.toHaveBeenCalled();
  expect((await read(delivery, donor, '/route').expect(200)).body.route).toEqual({ coordinates, distanceMeters: 5000, durationSeconds: 600 });
  const [endpoint, settings] = fetch.mock.calls[0];
  expect(endpoint.origin).toBe(process.env.FOODSHARE_OSRM_URL.split('/osrm')[0]);
  expect(endpoint.pathname).toMatch(/^\/osrm\/route\/v1\/driving\//);
  expect(settings.redirect).toBe('error');
  await perform(delivery, 'cancel', recipient, { reason: 'Route exercise complete' }).expect(200);
});

test('chat persists unread counts and restricts membership, reporting and prior assignment threads', async () => {
  const delivery = await newDelivery();
  await perform(delivery, 'accept', first).expect(200);
  const path = `/deliveries/${delivery._id}/messages`;
  await api('get', path, second).expect(404);
  await api('get', path, admin).expect(404);
  const response = await post(path, donor, { body: 'Earmarked bins by the fixture counter.' }).expect(201);
  const message = response.body.message;
  expect(message).not.toHaveProperty('unreadFor');
  const result = (await api('get', path, first).expect(200)).body;
  expect(result.unread).toBe(1);
  await post(path + '/read', first, { through: message.sequence }).expect(204);
  expect((await api('get', path, first).expect(200)).body.unread).toBe(0);
  const reportPath = path + '/' + message._id + '/report';
  await post(reportPath, second, { details: 'An outsider cannot report a private message' }).expect(404);
  const firstReport = await post(reportPath, first, { details: 'Test moderation note.' }).expect(200);
  expect((await post(reportPath, first, { details: 'Repeat request.' }).expect(200)).body.incidentId).toBe(firstReport.body.incidentId);
  expect(await Incident.countDocuments({ reportedDelivery: delivery._id })).toBe(1);
  await api('get', `/admin/incidents/${firstReport.body.incidentId}/reported-message`, second).expect(403);
  expect((await api('get', `/admin/incidents/${firstReport.body.incidentId}/reported-message`, admin).expect(200)).body.message.body).toBe(message.body);
  await perform(delivery, 'reassign', donor, { reason: 'A different volunteer will collect' }).expect(200);
  await perform(delivery, 'accept', second).expect(200);
  await api('get', path, first).expect(404);
  expect((await api('get', path, second).expect(200)).body.messages).toEqual([]);
  await perform(delivery, 'cancel', recipient, { reason: 'Done testing' }).expect(200);
});

test('a collected failed delivery stays locked and expired tasks release volunteer capacity', async () => {
  const delivery = await newDelivery();
  await perform(delivery, 'accept', first).expect(200);
  const code = (await proof(delivery, 'pickup', donor).expect(201)).body.code;
  await perform(delivery, 'pickup', first, { code }).expect(200);
  await perform(delivery, 'fail', first, { reason: 'Drop-off unavailable after collection' }).expect(200);
  expect(await Incident.countDocuments({ donation: delivery.donation, type: 'food-safety' })).toBe(1);
  await perform(delivery, 'reassign', donor, { reason: 'Unsafe after collection' }).expect(409);
  await perform(delivery, 'cancel', recipient, { reason: 'Unsafe after collection' }).expect(409);
  await post(`/donations/${delivery.donation}/complete`, recipient).expect(409);
  const expired = await newDelivery();
  await perform(expired, 'accept', first).expect(200);
  await Delivery.updateOne({ _id: expired._id }, { $set: { pickupEnd: new Date(Date.now() - 10) } });
  await expireUnavailable(app.get('io'));
  expect((await Delivery.findById(expired._id)).status).toBe('failed');
  const next = await newDelivery();
  await perform(next, 'accept', first).expect(200);
  await perform(next, 'cancel', recipient, { reason: 'End test' }).expect(200);
});

test('direct pickup and requesting a volunteer cannot both win the same claimed donation', async () => {
  const donation = await newDonation(undefined, alternateRecipient);
  const booking = post('/deliveries', alternateRecipient, { donationId: donation._id, destination });
  const pickup = post(`/donations/${donation._id}/pickup`, alternateRecipient);
  const [task, direct] = await Promise.all([booking, pickup]);
  expect([task.status, direct.status]).toEqual(task.status === 201 ? [201, 409] : [409, 200]);
  const stored = await Donation.findById(donation._id).select('+delivery');
  expect(Boolean(stored.delivery)).toBe(task.status === 201);
});

test('a food safety hold stops tracking and prevents code redemption during an assignment', async () => {
  const delivery = await newDelivery(undefined, alternateRecipient);
  await perform(delivery, 'accept', first).expect(200);
  const issued = (await proof(delivery, 'pickup', donor).expect(201)).body.code;
  await post('/incidents', alternateRecipient, { type: 'donation-rejection', donationId: delivery.donation, details: 'Synthetic damaged packaging' }).expect(201);
  expect((await read(delivery, alternateRecipient, '/tracking').expect(200)).body.available).toBe(false);
  await perform(delivery, 'pickup', first, { code: issued }).expect(409);
  await perform(delivery, 'reassign', alternateRecipient, { reason: 'Cannot move held food' }).expect(409);
  await perform(delivery, 'cancel', alternateRecipient, { reason: 'Food is held for review' }).expect(200);
});

test('complete matching-to-delivery and direct pickup update scoped analytics and durable facts', async () => {
  const receiver = alternateRecipient;
  const routing = require('../domains/matching/routing');
  process.env.FOODSHARE_OSRM_URL = 'https://routing.example.invalid';
  jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 120, distanceMeters: 800, coordinates: [[18.52,73.85],[18.53,73.87]] });
  const time = Date.now();
  const payload = {
    title: 'Combined workflow fixture', description: 'Controlled end-to-end food handover', foodType: 'produce',
    quantity: { amount: 4, unit: 'servings' }, allergens: ['none'],
    preparationDate: new Date(time-3600000), expiryDate: new Date(time+7200000),
    pickupWindow: { startTime: new Date(time-60000), endTime: new Date(time+3600000) },
    location: { address: { street:'1 Fixture Road',city:'Pune',state:'MH',zipCode:'411001',country:'India' }, coordinates:{type:'Point',coordinates:[73.85,18.52]} },
    safety: { dietary:'vegetarian',storage:'refrigerated',packaging:'sealed',handlingAcknowledged:true }
  };
  const { body:{ donation } } = await post('/donations',donor,payload).expect(201);
  await api('put','/matching/preferences',receiver).send({ origin:[73.87,18.53],radiusMiles:20,maxTravelMinutes:30,handlingMinutes:5,
    capacity:{amount:10,unit:'servings'},categories:['produce'],storage:['refrigerated'],excludedAllergens:[],vegetarianOnly:true,routeConsent:true }).expect(200);
  const recommendations=(await api('get','/matching',receiver).expect(200)).body.recommendations;
  expect(recommendations.some(item=>item._id===donation._id)).toBe(true);
  await post(`/matching/${donation._id}/claim`,receiver).expect(200);
  const task=(await post('/deliveries',receiver,{donationId:donation._id,destination}).expect(201)).body.delivery;
  await api('put','/deliveries/volunteer/profile',first).send(preferences({routeConsent:true,maxRouteMinutes:120})).expect(200);
  expect((await api('get','/deliveries/recommendations',first).expect(200)).body.tasks.some(item=>item._id===task._id)).toBe(true);
  await perform(task,'accept',first).expect(200);
  const plan=(await read(task,first,'/plan').expect(200)).body;
  expect(plan.feasible).toBe(true);expect(plan.stops.map(stop=>stop.kind)).toEqual(['pickup','drop-off']);
  const consent=(await api('put',`/deliveries/${task._id}/tracking/consent`,first).send({enabled:true}).expect(200)).body;
  await api('put',`/deliveries/${task._id}/tracking`,first).send({consentId:consent.consentId,coordinates:[73.85,18.52],accuracy:10,capturedAt:new Date().toISOString()}).expect(204);
  expect((await read(task,receiver,'/tracking').expect(200)).body.freshness).toBe('live');
  const pickup=(await proof(task,'pickup',donor).expect(201)).body.code;
  await perform(task,'pickup',first,{code:pickup}).expect(200);await perform(task,'transit',first).expect(200);
  const code=(await proof(task,'deliver',receiver).expect(201)).body.code;
  await perform(task,'deliver',first,{code}).expect(200);
  expect((await Donation.findById(donation._id)).status).toBe('completed');
  expect((await read(task,receiver,'/tracking').expect(200)).body.location).toBeNull();
  const direct=await newDonation(undefined, receiver);
  await post(`/donations/${direct._id}/pickup`,receiver).expect(200);await post(`/donations/${direct._id}/complete`,receiver).expect(200);
  for(const actor of [donor,receiver,first,admin]) {
    const response=(await api('get','/analytics/summary',actor).expect(200)).body;
    expect(actor.user.role==='volunteer'?response.deliveries.states.delivered:response.donations.states.completed).toBeGreaterThanOrEqual(1);
  }
  expect(await require('../models/Notification').countDocuments({donationId:donation._id})).toBeGreaterThan(0);
  expect(await require('../models/DomainEvent').countDocuments({source:donation._id,kind:'donation-completed'})).toBe(1);
});

test('delivery lists batch unread counts and isolate the current participant and assignment thread', async () => {
  const Message = require('../models/DeliveryMessage');
  const { unreadCounts } = require('../domains/logistics/unread');
  const records = [0,1,2].map(index=>({_id:new mongoose.Types.ObjectId(),donor:donor.user._id,recipient:recipient.user._id,volunteer:first.user._id,thread:2,index}));
  await Message.create(records.flatMap(record=>[
    {delivery:record._id,thread:2,sequence:1,sender:first.user._id,body:'Controlled unread message',unreadFor:[donor.user._id]},
    {delivery:record._id,thread:1,sequence:1,sender:first.user._id,body:'Old assignment thread',unreadFor:[donor.user._id]}
  ]));
  const scoped=await unreadCounts(records,await User.findById(donor.user._id));
  expect([...scoped.values()]).toEqual([1,1,1]);
  expect((await unreadCounts(records,await User.findById(outsider.user._id))).size).toBe(0);
  const counts=jest.spyOn(Message,'countDocuments');const batches=jest.spyOn(Message,'aggregate');
  await api('get','/deliveries?limit=30',donor).expect(200);
  expect(counts).not.toHaveBeenCalled();expect(batches).toHaveBeenCalledTimes(1);
});
