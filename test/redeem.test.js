'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, MINUTE } = require('./helper');

const servers = [];
const fresh = async (...a) => { const s = await start(...a); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });

test('[W017] a redeem returns 200 and stamps status, when and where', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  const { status, body } = await s.redeem(booking.code, 'v1');
  assert.equal(status, 200);
  assert.equal(body.status, 'redeemed');
  assert.equal(body.redeemedVenueId, 'v1');
  assert.equal(body.redeemedAt, new Date(s.clock.ms).toISOString());
  assert.equal(body.code, booking.code);
});

test('[W004] the same code cannot be redeemed twice', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  assert.equal((await s.redeem(booking.code, 'v1')).status, 200);
  const second = await s.redeem(booking.code, 'v1');
  assert.equal(second.status, 409);
  assert.equal(second.body.error, 'ALREADY_REDEEMED');
});

test('[W021] the ALREADY_REDEEMED message names when and where it was first redeemed', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  const { body: redeemed } = await s.redeem(booking.code, 'v1');
  const { body } = await s.redeem(booking.code, 'v1');
  assert.ok(body.message.includes(redeemed.redeemedAt), body.message);
  assert.ok(body.message.includes('v1'), body.message);
});

test('[W005] a code presented at the wrong venue is 422 and stays unredeemed', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  const { status, body } = await s.redeem(booking.code, 'v2');
  assert.equal(status, 422);
  assert.equal(body.error, 'WRONG_VENUE');
  assert.equal((await s.user('u1')).body.bookings[0].status, 'active', 'must remain redeemable');
  assert.equal((await s.redeem(booking.code, 'v1')).status, 200);
});

test('[W005] a wrong-venue attempt with a venue that does not exist is still 422', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  assert.equal((await s.redeem(booking.code, 'ghost-gym')).body.error, 'WRONG_VENUE');
});

test('[W006] a code older than 10 minutes is 410 CODE_EXPIRED', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  s.clock.ms += 10 * MINUTE + 1;
  const { status, body } = await s.redeem(booking.code, 'v1');
  assert.equal(status, 410);
  assert.equal(body.error, 'CODE_EXPIRED');
});

test('[W006] a code redeems at 9:59 and fails at 10:01', async () => {
  const s = await fresh();
  const a = (await s.book('u1', 'v2')).body;
  const b = (await s.book('u1', 'v2')).body;
  s.clock.ms += 9 * MINUTE + 59 * 1000;
  assert.equal((await s.redeem(a.code, 'v2')).status, 200, 'inside the window must work');
  s.clock.ms += 2 * MINUTE;
  assert.equal((await s.redeem(b.code, 'v2')).status, 410);
});

test('[W006] exactly at expiresAt the code still redeems; one ms later it does not', async () => {
  const s = await fresh();
  const a = (await s.book('u1', 'v2')).body;
  const b = (await s.book('u1', 'v2')).body;
  s.clock.ms = Date.parse(a.expiresAt);
  assert.equal((await s.redeem(a.code, 'v2')).status, 200, 'boundary is inclusive');
  s.clock.ms = Date.parse(b.expiresAt) + 1;
  assert.equal((await s.redeem(b.code, 'v2')).status, 410);
});

test('[W025] a redeemed booking stays redeemed long after it would have expired', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  await s.redeem(booking.code, 'v1');
  s.clock.ms += 60 * MINUTE;
  assert.equal((await s.user('u1')).body.bookings[0].status, 'redeemed');
  assert.equal((await s.redeem(booking.code, 'v1')).body.error, 'ALREADY_REDEEMED');
});

test('[W025] an expired code cannot be redeemed later by any venue', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  s.clock.ms += 30 * MINUTE;
  assert.equal((await s.redeem(booking.code, 'v1')).body.error, 'CODE_EXPIRED');
  assert.equal((await s.redeem(booking.code, 'v2')).body.error, 'CODE_EXPIRED',
    'expiry is checked before the venue, so an expired code leaks nothing about its venue');
});

test('[W016] an unknown code is 404 CODE_NOT_FOUND', async () => {
  const s = await fresh();
  const { status, body } = await s.redeem('deadbeefdeadbeef', 'v1');
  assert.equal(status, 404);
  assert.equal(body.error, 'CODE_NOT_FOUND');
});

test('[W015] a bad redeem body is 400 BAD_REQUEST', async () => {
  const s = await fresh();
  for (const body of [{}, { code: 'x' }, { venueId: 'v1' }, { code: '', venueId: 'v1' },
                       { code: 'x', venueId: 7 }]) {
    const r = await s.raw('POST', '/bookings/redeem', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, 'BAD_REQUEST');
  }
});

test('[W008] a failed redeem is logged with its code', async () => {
  const s = await fresh();
  await s.redeem('nope', 'v1');
  assert.ok(s.logs.some((l) => l.includes('CODE_NOT_FOUND') && l.includes('/bookings/redeem')),
    s.logs.join(' | '));
});

test('[W004] parallel redeems of one code give exactly one success', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  const results = await Promise.all(Array.from({ length: 4 }, () => s.redeem(booking.code, 'v1')));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.body.error === 'ALREADY_REDEEMED').length, 3);
});

test('[W006] an expired code at the wrong venue answers 410, not 422', async () => {
  const s = await fresh();
  const { body: booking } = await s.book('u1', 'v1');
  s.clock.ms += 30 * MINUTE;
  assert.equal((await s.redeem(booking.code, 'v2')).body.error, 'CODE_EXPIRED',
    'expiry is checked before the venue, on purpose: a dead code reveals nothing');
});
