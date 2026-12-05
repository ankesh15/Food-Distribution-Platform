const request = require('supertest');
const app = require('../index');
afterAll(()=>app.shutdown());
test.each(['$where','field.path','items[0]','field]'])('rejects unsafe query key %s before routing',async key=>{
 const response=await request(app).get('/api/live').query({[key]:'ordinary value'});
 expect(response.status).toBe(400);expect(response.body.message).toBe('Invalid input structure');
});
test.each(['$gt','field.path','items[0]'])('rejects unsafe nested body key %s',async key=>{
 await request(app).post('/api/unknown-input-probe').set('Origin','http://localhost:3000').set('X-FoodShare-CSRF','1')
  .send({email:'fixture@example.invalid',password:'fixture-password',extra:{[key]:'x'}}).expect(400).expect({message:'Invalid input structure'});
});
test('does not reject ordinary values containing money, dots or brackets',async()=>{
 await request(app).get('/api/live').query({search:'$5 [food].'}).expect(200);
});
