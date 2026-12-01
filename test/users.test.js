'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, MINUTE } = require('./helper');

const servers = [];
const fresh = async (...a) => { const s = await start(...a); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });

test('[W018] a user comes back with name, current credits and no bookings', async () => {
  const s = await fresh();
  const { status, body } = await s.user('u1');
  assert.equal(status, 200);
  assert.partialDeepStrictEqual(body, { id: 'u1', name: 'Asha Mehta', credits: 1000, bookings: [] });
});

test('[W018] bookings come back newest first with live credits', async () => {
  const s = await fresh();
  const first = (await s.book('u1', 'v1')).body;
  s.clock.ms += MINUTE;
  const second = (await s.book('u1', 'v2')).body;
  const { body } = await s.user('u1');
  assert.equal(body.credits, 1000 - 450 - 300);
  assert.deepEqual(body.bookings.map((b) => b.code), [second.code, first.code]);
});

test('[W018] a user only ever sees their own bookings', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');
  assert.equal((await s.user('u2')).body.bookings.length, 0);
});

test('[W018] each booking carries its computed status, redeemed and active side by side', async () => {
  const s = await fresh();
  const a = (await s.book('u1', 'v2')).body;
  const b = (await s.book('u1', 'v2')).body;
  await s.redeem(a.code, 'v2');
  const byCode = Object.fromEntries((await s.user('u1')).body.bookings.map((x) => [x.code, x.status]));
  assert.deepEqual(byCode, { [a.code]: 'redeemed', [b.code]: 'active' });
});

test('[W020] an unredeemed booking reads as expired after 10 minutes, with no timer', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');
  assert.equal((await s.user('u1')).body.bookings[0].status, 'active');
  s.clock.ms += 10 * MINUTE + 1;
  assert.equal((await s.user('u1')).body.bookings[0].status, 'expired');
});

test('[W020] expiry never gives the credit back', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');
  s.clock.ms += 60 * MINUTE;
  assert.equal((await s.user('u1')).body.credits, 550, 'no refund on expiry, by design');
});

test('[W019] an unknown user is 404 USER_NOT_FOUND', async () => {
  const s = await fresh();
  const { status, body } = await s.user('ghost');
  assert.equal(status, 404);
  assert.equal(body.error, 'USER_NOT_FOUND');
});

test('[W023] an unknown route is a 404 in the standard error shape', async () => {
  const s = await fresh();
  const { status, body } = await s.raw('GET', '/nope');
  assert.equal(status, 404);
  assert.deepEqual(Object.keys(body).sort(), ['error', 'message']);
});
