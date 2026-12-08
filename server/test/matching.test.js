const request = require('supertest');
const { performance } = require('node:perf_hooks');
const app = require('../index');
const runtime = require('./runtime');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Preferences = require('../models/MatchingPreferences');
const FoodRequest = require('../models/FoodRequest');
const { evaluate, sortMatches, weights } = require('../domains/matching/scoring');
const routing = require('../domains/matching/routing');
const service = require('../domains/matching/service');
const { verifiedLogin } = require('./authFixtures');

let actor, donor;
const config = {
  origin: [73.85, 18.52], capacity: { amount: 10, unit: 'servings' }, categories: ['prepared'],
  storage: ['refrigerated'], excludedAllergens: ['nuts'], radiusMiles: 20, maxTravelMinutes: 30,
  handlingMinutes: 5, vegetarianOnly: true, routeConsent: true
};
function fixture(overrides = {}) {
  const now = Date.now();
  return {
    donor: donor._id, title: 'Matching fixture', description: 'Isolated prepared food', foodType: 'prepared',
    preparationDate: new Date(now - 3_600_000), expiryDate: new Date(now + 7_200_000),
    pickupWindow: { startTime: new Date(now - 60_000), endTime: new Date(now + 3_600_000) },
    quantity: { amount: 4, unit: 'servings' }, allergens: ['none'],
    safety: { dietary: 'vegetarian', storage: 'refrigerated', packaging: 'sealed', handlingAcknowledged: true },
    location: { address: { street: 'Private fixture address', city: 'Pune', state: 'MH', zipCode: '411001' },
      coordinates: { type: 'Point', coordinates: [73.87, 18.53] } }, ...overrides
  };
}
beforeAll(async () => {
  await runtime.open();
  [donor] = await User.create([{ email: 'match-donor@example.invalid', password: 'Synthetic-pass-123', role: 'donor',
    isVerified: true, profile: { firstName: 'Donor', lastName: 'Test' } },
  { email: 'match-recipient@example.invalid', password: 'Synthetic-pass-123', role: 'recipient',
    isVerified: true, profile: { firstName: 'Recipient', lastName: 'Test' } }]);
  actor = await verifiedLogin(app, 'match-recipient@example.invalid', 'Synthetic-pass-123');
});
afterEach(async () => {
  jest.restoreAllMocks();
  delete process.env.FOODSHARE_MATCH_WEIGHTS;
  delete process.env.FOODSHARE_OSRM_URL;
  routing.clearCache();
  await Donation.deleteMany({});
  await Preferences.deleteMany({});
  await FoodRequest.deleteMany({});
});
afterAll(async () => { await app.shutdown(); await runtime.close(); });
const auth = () => ({ Authorization: `Bearer ${actor.accessToken}` });

test('constraint ranking is bounded, deterministic and rejects impossible windows', () => {
  const donation = fixture();
  const prefs = { ...config, returnSeconds: 600 };
  const now = Date.now();
  const match = evaluate(donation, prefs, 600, undefined, now);
  expect(match.score).toBeGreaterThanOrEqual(0);
  expect(match.score).toBeLessThanOrEqual(100);
  expect(evaluate(donation, prefs, 600, undefined, now)).toEqual(match);
  expect(evaluate({ ...donation, expiryDate: new Date(Date.now() + 500_000) }, prefs, 600)).toBeNull();
  expect(evaluate(donation, prefs, NaN)).toBeNull();
  const a = { _id: 'a', expiryDate: donation.expiryDate, match };
  const b = { ...a, _id: 'b' };
  expect([b, a].sort(sortMatches).map(item => item._id)).toEqual(['a', 'b']);
  process.env.FOODSHARE_MATCH_WEIGHTS = '{"distance":-1}';
  expect(weights).toThrow();
});

test('receiving compatibility rejects unknown allergens, unsupported storage and excessive quantity', () => {
  const donation = fixture();
  expect(service.compatible(donation, config)).toBe(true);
  for (const change of [{ allergens: [] }, { allergens: ['nuts'] }, { quantity: { amount: 11, unit: 'servings' } },
    { safety: { ...donation.safety, storage: 'hot' } }, { safety: { ...donation.safety, dietary: 'non-vegetarian' } },
    { foodType: 'meat' }]) expect(service.compatible({ ...donation, ...change }, config)).toBe(false);
});

test('authenticated matching excludes expired, held, claimed and incompatible food without exposing addresses', async () => {
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  const road = jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 600, distanceMeters: 2500 });
  await request(app).put('/api/matching/preferences').set(auth()).send(config).expect(200);
  const eligible = await Donation.create(fixture());
  await Donation.collection.insertMany([
    fixture({ expiryDate: new Date(Date.now() - 1) }),
    fixture({ status: 'claimed', claimedBy: { recipient: actor.user._id } }),
    fixture({ safetyHold: { incident: eligible._id, disposition: 'hold' } }),
    fixture({ allergens: ['nuts'] })
  ]);
  await request(app).get('/api/matching').expect(401);
  const result = (await request(app).get('/api/matching').set(auth()).expect(200)).body;
  expect(result.recommendations.map(item => item._id)).toEqual([eligible.id]);
  expect(JSON.stringify(result)).not.toContain('Private fixture address');
  expect(result.recommendations[0].location.coordinates.coordinates).toEqual([73.9, 18.5]);
  expect(road).toHaveBeenCalledTimes(2);
  await Donation.updateOne({ _id: eligible._id }, { $set: { status: 'cancelled' } });
  await request(app).post(`/api/matching/${eligible._id}/claim`).set(auth()).expect(409);
});

test('road failures and requests belonging to another recipient cannot produce matches', async () => {
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  await Preferences.create({ ...config, owner: actor.user._id });
  await Donation.create(fixture());
  const { HttpError } = require('../utils/httpError');
  jest.spyOn(routing, 'road').mockRejectedValue(new HttpError(502, 'Provider offline'));
  const result = await service.recommendations({ _id: actor.user._id });
  expect(result.recommendations).toEqual([]);
  expect(result.unavailableCandidates).toBe(1);
  const demand = await FoodRequest.create({ recipient: donor._id, title: 'Private request', quantity: '4 servings', location: 'Private' });
  await request(app).get('/api/matching?requestId=' + demand._id).set(auth()).expect(404);
});

test('routing validates duration and caches directed routes without accepting malformed geometry', async () => {
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    code: 'Ok', routes: [{ duration: 90, distance: 100 }]
  })));
  await routing.road([1, 2], [3, 4]);
  await routing.road([1, 2], [3, 4]);
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockResolvedValue(new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 100 }] })));
  await expect(routing.road([3, 4], [1, 2])).rejects.toThrow('Invalid road route');
});

test('a reproducible 10000-candidate ranking benchmark remains deterministic', () => {
  const donation = fixture();
  const now = Date.now();
  const started = performance.now();
  const result = Array.from({ length: 10000 }, (_, index) => ({
    _id: String(index).padStart(5, '0'), expiryDate: donation.expiryDate,
    match: evaluate(donation, { ...config, returnSeconds: 60 }, 60, undefined, now)
  })).filter(item => item.match).sort(sortMatches);
  expect(result).toHaveLength(10000);
  expect(result[0]._id).toBe('00000');
  console.info(JSON.stringify({ benchmark: 'rank-10000', milliseconds: performance.now() - started }));
});

test('claiming a recommendation rechecks listing revision after routing', async () => {
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  await Preferences.create({ ...config, owner: actor.user._id });
  const donation = await Donation.create(fixture());
  const original = require('../domains/donations/service').change;
  const guard = jest.spyOn(require('../domains/donations/service'), 'change').mockImplementationOnce(async (...args) => {
    await Donation.updateOne({ _id: donation._id }, { $set: { quantity: { amount: 100, unit: 'servings' } }, $inc: { __v: 1 } });
    return original(...args);
  });
  jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 60, distanceMeters: 200 });
  await request(app).post(`/api/matching/${donation._id}/claim`).set(auth()).expect(409);
  expect(guard).toHaveBeenCalled();
  expect((await Donation.findById(donation._id)).status).toBe('available');
});

test('an eligible match can be reserved through the existing donation claim workflow', async () => {
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  await Preferences.create({ ...config, owner: actor.user._id });
  const donation = await Donation.create(fixture());
  jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 60, distanceMeters: 200 });
  const response = await request(app).post(`/api/matching/${donation._id}/claim`).set(auth()).expect(200);
  expect(response.body.donation.status).toBe('claimed');
  expect(String((await Donation.findById(donation._id)).claimedBy.recipient)).toBe(actor.user._id);
});

test('request dietary and preferred time constraints are stricter than general receiving preferences', () => {
  const { validateDemand, demandCompatible, demandWindow } = require('../domains/matching/demand');
  const needs = validateDemand({ vegetarianOnly: true, storage: ['hot'], excludedAllergens: ['nuts'] });
  expect(demandCompatible(fixture(), { foodType: 'prepared', requirements: needs })).toBe(false);
  expect(() => validateDemand({ excludedAllergens: ['none'] })).toThrow();
  expect(() => validateDemand({ earliestAt: 'invalid' })).toThrow();
  const now = Date.now();
  const demand = { expiresAt: new Date(now + 600000), requirements: { latestAt: new Date(now + 300000) } };
  expect(demandWindow(demand).latestAt).toBe(now + 300000);
});

test('fairness contributes only after eligibility and favors fewer recorded allocations', () => {
  const food = fixture();
  const prefs = { ...config, returnSeconds: 60 };
  const now = Date.now();
  const fewer = evaluate(food, { ...prefs, recentAllocations: 0 }, 60, undefined, now);
  const more = evaluate(food, { ...prefs, recentAllocations: 5 }, 60, undefined, now);
  expect(fewer.score).toBeGreaterThan(more.score);
  expect(evaluate(food, { ...prefs, recentAllocations: 0 }, 999999, undefined, now)).toBeNull();
});

test('nearby and viewport search use coarse positions and the existing geospatial index', async () => {
  await Donation.create(fixture());
  await Donation.create(fixture({ location: { address: { street: 'Distant private location', city: 'Mumbai', state: 'MH', zipCode: '400001' },
    coordinates: { type: 'Point', coordinates: [72.87, 19.07] } } }));
  const search = filters => request(app).post('/api/donations/search').send(filters);
  const response = await search({ latitude: 18.5, longitude: 73.9, maxDistance: 10, sortBy: 'distance', sortOrder: 'asc' })
    .expect('Cache-Control', 'no-store').expect(200);
  expect(response.body.donations).toHaveLength(1);
  expect(JSON.stringify(response.body)).not.toContain('Private fixture address');
  const viewport = await search({ west: 73.89, east: 73.91, south: 18.49, north: 18.51 }).expect(200);
  expect(viewport.body.donations).toHaveLength(1);
  await search({ west: 10, east: -10, south: -5, north: 5 }).expect(400);
  const explain = await Donation.find({ 'location.coordinates': { $geoWithin: { $centerSphere: [[73.9, 18.5], 15 / 3958.8] } } })
    .explain('executionStats');
  expect(explain.executionStats.nReturned).toBe(1);
  expect(JSON.stringify(explain.queryPlanner.winningPlan)).toContain('location.coordinates_2dsphere');
  console.info(JSON.stringify({ benchmark: 'existing-geo-index', returned: explain.executionStats.nReturned,
    documentsExamined: explain.executionStats.totalDocsExamined, keysExamined: explain.executionStats.totalKeysExamined }));
});

test('volunteer routing rejects an impossible full delivery window and accepts a feasible ordered trip', async () => {
  const { feasibility } = require('../domains/matching/volunteer');
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 600, distanceMeters: 2000 });
  const now = Date.now();
  const task = { pickup: { coordinates: [1, 2] }, dropoff: { coordinates: [3, 4] },
    pickupStart: new Date(now), pickupEnd: new Date(now + 1800000), deadline: new Date(now + 3600000) };
  const profile = { routeConsent: true, transportation: 'car', serviceCenter: [1, 1],
    availability: [{ start: new Date(now), end: new Date(now + 3600000) }] };
  expect(await feasibility(task, profile, now)).toMatchObject({ arrivalSeconds: 600, carryingSeconds: 600 });
  expect(await feasibility({ ...task, deadline: new Date(now + 600000) }, profile, now)).toBeNull();
  expect(await feasibility(task, { ...profile, routeConsent: false }, now)).toBeNull();
});

test('recommendation receipts deduplicate generation and link successful reservations', async () => {
  const Recommendation = require('../models/Recommendation');
  process.env.FOODSHARE_OSRM_URL = 'https://routes.example.invalid';
  await Preferences.create({ ...config, owner: actor.user._id });
  const food = await Donation.create(fixture());
  jest.spyOn(routing, 'road').mockResolvedValue({ durationSeconds: 60, distanceMeters: 200 });
  const account = await User.findById(actor.user._id);
  const [first, second] = await Promise.all([service.recommendations(account), service.recommendations(account)]);
  expect(String(first.recommendations[0].recommendationId)).toBe(String(second.recommendations[0].recommendationId));
  expect(await Recommendation.countDocuments({ donation: food._id })).toBe(1);
  await service.claim(food._id, account);
  const claimed = await Donation.findById(food._id).select('+matchRecommendation');
  expect(String(claimed.matchRecommendation)).toBe(String(first.recommendations[0].recommendationId));
});
