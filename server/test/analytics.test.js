const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const app = require('../index');
const User = require('../models/User');
const Donation = require('../models/Donation');
const FoodRequest = require('../models/FoodRequest');
const Delivery = require('../models/Delivery');
const Recommendation = require('../models/Recommendation');
const DomainEvent = require('../models/DomainEvent');
const Cursor = require('../models/AnalyticsCursor');
const { summary } = require('../domains/analytics/service');
const { options, day } = require('../domains/analytics/input');
const { record, reconcile, donationFacts } = require('../domains/analytics/events');
const { fit } = require('../domains/analytics/forecast');
const { cell } = require('../domains/analytics/export');
const { verifiedLogin } = require('./authFixtures');
let replica, donor, recipient, other, volunteer, admin, auth;
const now = new Date(), today = new Date(now.toISOString().slice(0,10));
const created = new Date(+today - 5 * day);
const period = options({ from: new Date(+today - 30 * day).toISOString().slice(0,10), to: today.toISOString().slice(0,10) });
function fixture(overrides = {}) {
  return { donor: donor._id, title: 'Synthetic analytics listing', description: 'Local test only', foodType: 'produce',
    preparationDate: created, expiryDate: new Date(+today + day), pickupWindow: { startTime: created, endTime: new Date(+today + day) },
    quantity: { amount: 3, unit: 'kilograms' }, location: { address: { street: 'Private fixture road', city: 'Pune', state: 'MH', zipCode: '411001' } },
    createdAt: created, ...overrides };
}
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/food-mongo-binaries' }, replSet: { count:1 } });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
  const users = await User.create(['donor','recipient','donor','volunteer','admin'].map((role,index)=>({ email:`analytics-${index}@example.invalid`, password:'Synthetic-only-456', role, isVerified:true, profile:{ firstName:'Fixture',lastName:'Test' } })));
  [donor,recipient,other,volunteer,admin] = users;
  auth = await verifiedLogin(app, donor.email,'Synthetic-only-456');
});
afterEach(async () => { jest.restoreAllMocks(); await Promise.all([Donation, FoodRequest, Delivery, Recommendation, DomainEvent, Cursor].map(model=>model.deleteMany({}))); });
afterAll(async () => { await app.shutdown(); await replica?.stop(); });
const get = path => request(app).get('/api/analytics'+path).set('Authorization',`Bearer ${auth.accessToken}`);
test('empty datasets report null rates and no inferred people or travel',async()=>{
  const result=await summary(donor,period);
  expect(result.donations.total).toBe(0); expect(result.donations.completionRate).toBeNull();
  expect(result.deliveries.recordedTravelMeters).toBeNull(); expect(result.operational).toBeNull();
});
test('donation metrics separate units, enforce ownership and use effective expiry',async()=>{
  await Donation.create([
    fixture({status:'completed',claimedBy:{recipient:recipient._id,claimedAt:new Date(+created+60000),pickupTime:new Date(+created+180000),completedAt:new Date(+created+240000)}}),
    fixture({quantity:{amount:2,unit:'boxes'},status:'completed',claimedBy:{recipient:recipient._id}}),
    fixture({expiryDate:new Date(+today-60000),pickupWindow:{startTime:created,endTime:new Date(+today-60000)}}),
    fixture({donor:other._id})
  ]);
  const result=await summary(donor,period);
  expect(result.donations.total).toBe(3); expect(result.donations.states).toEqual({completed:2,expired:1});
  expect(result.donations.quantities).toEqual([{_id:'boxes',amount:2},{_id:'kilograms',amount:3}]);
  expect(result.donations.timing.minutesToClaim).toBe(1); expect(result.donations.timing.minutesClaimToPickup).toBe(2);
  expect(JSON.stringify(result)).not.toContain('Private fixture');
  expect((await summary(recipient,period)).donations.total).toBe(2);
  expect((await summary(volunteer,period)).donations.total).toBe(0);
});
test('UTC creation cohort excludes both outside boundaries and supports weekly/monthly buckets',async()=>{
  await Donation.create([fixture({createdAt:period.from}),fixture({createdAt:new Date(+period.from-1)}),fixture({createdAt:period.to})]);
  expect((await summary(donor,period)).donations.total).toBe(1);
  expect((await summary(donor,{...period,interval:'week'})).donations.trend).toHaveLength(1);
  expect((await summary(donor,{...period,interval:'month'})).donations.trend).toHaveLength(1);
});
test('request demand excludes expired and cancelled rows, preserves unknown quantities',async()=>{
  const base={recipient:recipient._id,title:'Demand fixture',quantity:'Legacy declared amount',location:'Private address',publicArea:'Pune',createdAt:created};
  await FoodRequest.create([{...base,structuredQuantity:{amount:6,unit:'servings'}},{...base,expiresAt:new Date(+now-1),structuredQuantity:{amount:9,unit:'servings'}},{...base,status:'cancelled'},{...base}]);
  const result=await summary(recipient,period);
  expect(result.requests.total).toBe(4);
  expect(result.requests.outstanding.find(row=>row._id==='servings').amount).toBe(6);
  expect(result.requests.outstanding.find(row=>row._id==='unmeasured').requests).toBe(1);
  expect(result.requests.regions).toEqual([]);
  const platform=await summary(admin,period);expect(platform.requests.regions[0]).toEqual({_id:'Pune',count:4});
});
test('matching outcomes count receipt acceptance once and isolate recipients and donors',async()=>{
  const [listing]=await Donation.create([fixture({status:'completed',claimedBy:{recipient:recipient._id}})]);
  const receipt=await Recommendation.create({key:'dedup-key',donation:listing._id,donor:donor._id,recipient:recipient._id,score:87,category:'produce',generatedAt:created,expiresAt:new Date(+now+day)});
  await Donation.updateOne({_id:listing._id},{$set:{matchRecommendation:receipt._id}});
  const first=await summary(recipient,period);const second=await summary(recipient,period);
  expect(first.matching).toEqual(second.matching);expect(first.matching.accepted).toBe(1);expect(first.matching.completed).toBe(1);expect(first.matching.acceptedScore).toBe(87);
  expect((await summary(other,period)).matching.generated).toBe(0);
  expect((await summary(donor,period)).matching.generated).toBe(1);
  await Donation.updateOne({_id:listing._id},{$set:{status:'claimed',expiryDate:new Date(+now-1000),'pickupWindow.endTime':new Date(+now-1000)}});
  expect((await summary(recipient,period)).matching.expired).toBe(1);
});
test('API rejects unsigned access, scope override, invalid dates and excessive ranges',async()=>{
  await request(app).get('/api/analytics/summary').expect(401);
  for(const query of ['?userId='+other.id,'?from=2026-02-30','?from=2020-01-01','?interval=year','?unit=all','?to=9999-12-31']) await get('/summary'+query).expect(400);
  await get('/events').expect(403);
});
test('CSV export is scoped, bounded, private and spreadsheet formula safe',async()=>{
  await Donation.create([fixture(),fixture({donor:other._id})]);
  const response=await get('/export').expect(200);
  expect(response.headers['content-type']).toContain('text/csv');expect(response.headers['cache-control']).toBe('no-store');
  expect(response.text).toContain('"available","records","1"');expect(response.text).not.toContain(donor.email);
  for(const text of ['=1+1',' +cmd','-2+3','@SUM(A1)','\tfoo','\rfoo']) expect(cell(text).startsWith('"\'')).toBe(true);
  expect(cell('safe,"quoted"')).toBe('"safe,""quoted"""');
  const platformCsv=require('../domains/analytics/export').csv(await summary(admin,period));
  expect(platformCsv).toContain('registeredAccounts');expect(response.text).not.toContain('registeredAccounts');
});
test('idempotent events survive duplicate concurrent processing and sanitize payloads',async()=>{
  const id=new mongoose.Types.ObjectId();
  await Promise.all(Array.from({length:5},()=>record('donation-created',id,created,{amount:3,unit:'servings',password:'secret',address:'private'})));
  expect(await DomainEvent.countDocuments()).toBe(1);expect(JSON.stringify(await DomainEvent.findOne())).not.toMatch(/secret|private|password/);
});
test('source reconciliation retries after a failed event write without advancing its cursor',async()=>{
  await Donation.create(fixture());
  jest.spyOn(DomainEvent,'updateOne').mockRejectedValueOnce(new Error('Controlled storage outage'));
  await expect(reconcile()).rejects.toThrow('Controlled storage outage');
  expect(await Cursor.findById('donations')).toBeNull();
  jest.restoreAllMocks();await reconcile();await reconcile();
  expect(await DomainEvent.countDocuments({kind:'donation-created'})).toBe(1);
});
test('event failure rolls back a transactional domain change',async()=>{
  const item=await Donation.create(fixture());
  await expect(mongoose.connection.transaction(async session=>{
    const updated=await Donation.findOneAndUpdate({_id:item._id},{$set:{status:'cancelled',cancelledAt:new Date()}},{session,new:true});
    await donationFacts(updated,session);throw new Error('Controlled transaction crash');
  })).rejects.toThrow('Controlled transaction crash');
  expect((await Donation.findById(item._id)).status).toBe('available');expect(await DomainEvent.countDocuments()).toBe(0);
});
test('forecast endpoints refuse synthetic eligibility, unknown kinds and incompatible roles',async()=>{
  const response=await get('/forecast/surplus').expect(200);expect(response.body.status).toBe('insufficient-data');expect(response.body.experimental).toBe(false);expect(response.body.predictions).toBeUndefined();
  await get('/forecast/demand?unit=servings').expect(403);await get('/forecast/untrusted').expect(400);
});
test('baseline training is deterministic and chronological, and invalid series are rejected',()=>{
  const values=Array.from({length:140},(_,i)=>12+(i%7)*3);
  const a=fit(values,{observations:560,experimental:true});const b=fit(values,{observations:560,experimental:true});
  expect(a).toEqual(b);expect(a.status).toBe('available');expect(a.experimental).toBe(true);expect(a.method).toBe('seasonal-naive-7');
  expect(a.evaluation.mae).toBe(0);expect(a.split).toEqual({training:98,validation:21,test:21,chronological:true});expect(a.predictions).toHaveLength(7);
  const changed=[...values];changed[139]=10000;
  expect(fit(changed,{observations:560}).validation).toEqual(fit(values,{observations:560}).validation);
  expect(()=>fit([NaN])).toThrow();expect(()=>fit([-1])).toThrow();expect(fit(values,{observations:12}).status).toBe('insufficient-data');
});

test('adequate stored history produces bounded nonexperimental forecasts and excludes today', async()=>{
  const start=new Date(+today-140*day);
  const rows=Array.from({length:280},(_,i)=>({...fixture({createdAt:new Date(+start+Math.floor(i/2)*day)}),_id:new mongoose.Types.ObjectId(),status:'available'}));
  await Donation.collection.insertMany(rows);
  await Donation.collection.insertOne({...fixture({createdAt:today}),_id:new mongoose.Types.ObjectId(),status:'available'});
  const response=await get('/forecast/surplus?from='+start.toISOString().slice(0,10)).expect(200);
  expect(response.body.status).toBe('available');expect(response.body.experimental).toBe(false);
  expect(response.body.coverage.observations).toBe(280);expect(response.body.coverage.days).toBe(140);
  expect(response.body.predictions).toHaveLength(7);expect(response.body.predictions[0].date).toBe(today.toISOString().slice(0,10));
});
test('analytics date index bounds a reproducible 2000-row cohort query',async()=>{
  const rows=Array.from({length:2000},(_,i)=>({...fixture({createdAt:new Date(+today-(i<10?2:200)*day)}),_id:new mongoose.Types.ObjectId(),status:'available'}));
  await Donation.collection.insertMany(rows);
  await Donation.collection.createIndex({createdAt:1,_id:1},{name:'analytics_creation'});
  const filter={createdAt:{$gte:new Date(+today-3*day),$lt:today}};
  const indexed=await Donation.find(filter).hint('analytics_creation').explain('executionStats');
  const natural=await Donation.find(filter).hint({$natural:1}).explain('executionStats');
  expect(indexed.executionStats.nReturned).toBe(10);expect(indexed.executionStats.totalDocsExamined).toBe(10);
  expect(natural.executionStats.totalDocsExamined).toBe(2000);
  console.info('ANALYTICS_EXPLAIN',JSON.stringify({rows:2000,returned:indexed.executionStats.nReturned,indexedDocs:indexed.executionStats.totalDocsExamined,keys:indexed.executionStats.totalKeysExamined,naturalDocs:natural.executionStats.totalDocsExamined}));
});

test('read-only quality inspection reports missing data without changing source records',async()=>{
  await Donation.create(fixture());const before=await Donation.find().lean();
  const report=await require('../../scripts/inspect-analytics').inspect(mongoose.connection.db);
  expect(report.readOnly).toBe(true);expect(report.collections.donations.records).toBe(1);
  expect(await Donation.find().lean()).toEqual(before);
});
