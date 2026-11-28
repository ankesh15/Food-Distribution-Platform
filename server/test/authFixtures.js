const request = require('supertest');
const User = require('../models/User');
const { codeAt } = require('../services/adminMfa');

const origin = 'http://localhost:3000';
const headers = { Origin: origin, 'X-FoodShare-CSRF': '1' };
const adminCode = () => codeAt(Buffer.alloc(20), Math.floor(Date.now() / 30000));
const cookie = response => response.headers['set-cookie']?.[0]?.split(';')[0];
const authPost = (app, action) => request(app).post('/api/auth/' + action).set(headers);
async function verifiedLogin(app, email, password) {
  await User.updateOne({ email }, { $set: { isVerified: true } });
  const result = await authPost(app, 'login').send({ email, password }).expect(200);
  return { ...result.body, cookie: cookie(result) };
}
module.exports = { origin, headers, adminCode, cookie, authPost, verifiedLogin };
