'use strict';

// The error contract has to hold for bodies that never reach a route handler.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

const servers = [];
const fresh = async (...a) => { const s = await start(...a); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });

const post = (base, body, type = 'application/json') =>
  fetch(base, { method: 'POST', headers: { 'content-type': type }, body });

test('[W023][W008] malformed JSON is 400 BAD_JSON in the standard shape, and is logged', async () => {
  const s = await fresh();
  const res = await post(s.base + '/bookings', '{"userId":');
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('content-type')?.split(';')[0], 'application/json');
  const body = await res.json();
  assert.equal(body.error, 'BAD_JSON');
  assert.deepEqual(Object.keys(body).sort(), ['error', 'message']);
  assert.ok(s.logs.some((l) => l.includes('BAD_JSON') && l.includes('POST /bookings')),
    s.logs.join(' | '));
});

test('[W023] a non-JSON body sent as JSON is 400 BAD_JSON, not an HTML page', async () => {
  const s = await fresh();
  const res = await post(s.base + '/bookings/redeem', 'hello');
  assert.equal(res.status, 400);
  const text = await res.text();
  assert.ok(!text.includes('<!DOCTYPE'), 'must never answer with an HTML error page');
  assert.equal(JSON.parse(text).error, 'BAD_JSON');
});

test('[W023][W008] an oversize body is 413 BODY_TOO_LARGE in the standard shape, and is logged', async () => {
  const s = await fresh();
  const res = await post(s.base + '/bookings', JSON.stringify({ userId: 'u1', pad: 'x'.repeat(300_000) }));
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, 'BODY_TOO_LARGE');
  assert.ok(s.logs.some((l) => l.includes('BODY_TOO_LARGE')), s.logs.join(' | '));
});

test('[W023] a text/plain body is still 400 with the standard shape', async () => {
  const s = await fresh();
  const res = await post(s.base + '/bookings', 'userId=u1', 'text/plain');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'BAD_REQUEST');
});

test('[W023] extra and prototype-shaped fields in the body are ignored', async () => {
  const s = await fresh();
  const res = await post(s.base + '/bookings',
    '{"userId":"u1","venueId":"v2","credits":99999,"status":"redeemed","__proto__":{"x":1}}');
  assert.equal(res.status, 201);
  const booking = await res.json();
  assert.equal(booking.status, 'active', 'a client must not set its own status');
  assert.equal(booking.creditsSpent, 300);
  assert.equal((await s.user('u1')).body.credits, 700, 'a client must not grant itself credits');
  assert.equal({}.x, undefined, 'Object.prototype must be untouched');
});
