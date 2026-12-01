'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

const servers = [];
const fresh = async (...a) => { const s = await start(...a); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });

test('[W013] a booking returns 201 with the full booking', async () => {
  const s = await fresh();
  const { status, body } = await s.book('u1', 'v1');
  assert.equal(status, 201);
  assert.partialDeepStrictEqual(body, {
    userId: 'u1', venueId: 'v1', status: 'active', creditsSpent: 450,
    redeemedAt: null, redeemedVenueId: null,
  });
  assert.match(body.code, /^[0-9a-f]{16}$/);
  assert.ok(body.id && body.createdAt && body.expiresAt);
});

test('[W001] a booking costs the venue pricePerVisit, not a flat credit', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');                                   // v1 costs 450
  assert.equal((await s.user('u1')).body.credits, 1000 - 450);
});

test('[W001] a cheaper venue costs less, so the price is really the charge', async () => {
  const s = await fresh();
  await s.book('u1', 'v2');                                   // v2 costs 300
  assert.equal((await s.user('u1')).body.credits, 1000 - 300);
});

test('[W001] creditsSpent on the booking records what was charged', async () => {
  const s = await fresh();
  assert.equal((await s.book('u1', 'v1')).body.creditsSpent, 450);
  assert.equal((await s.book('u1', 'v2')).body.creditsSpent, 300);
});

test('[W024] expiresAt is exactly 10 minutes after createdAt', async () => {
  const s = await fresh();
  const { body } = await s.book('u1', 'v1');
  assert.equal(Date.parse(body.expiresAt) - Date.parse(body.createdAt), 10 * 60 * 1000);
});

test('[W002][W007] a user who cannot afford the venue is refused and not charged', async () => {
  const s = await fresh();
  const { status, body } = await s.book('u2', 'v2');          // 100 credits, venue costs 300
  assert.equal(status, 409);
  assert.equal(body.error, 'INSUFFICIENT_CREDITS');
  assert.ok(body.message.includes('100') && body.message.includes('300'), body.message);
  assert.equal(s.store.users.get('u2').credits, 100, 'a refusal must not charge anything');
});

test('[W002] affording one venue but not another is decided per venue', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 400;                      // enough for v2 (300), not v1 (450)
  assert.equal((await s.book('u1', 'v1')).body.error, 'INSUFFICIENT_CREDITS');
  assert.equal((await s.book('u1', 'v2')).status, 201);
  assert.equal(s.store.users.get('u1').credits, 100);
});

test('[W007] credits never go negative: the balance runs down and then refuses', async () => {
  const s = await fresh();
  for (let i = 0; i < 3; i++) assert.equal((await s.book('u1', 'v2')).status, 201); // 900 spent
  assert.equal(s.store.users.get('u1').credits, 100);
  assert.equal((await s.book('u1', 'v2')).body.error, 'INSUFFICIENT_CREDITS');
  assert.equal(s.store.users.get('u1').credits, 100, 'never below zero, never dipped');
});

test('[W002][W007] exactly enough credits books and lands on 0', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 450;
  assert.equal((await s.book('u1', 'v1')).status, 201);
  assert.equal(s.store.users.get('u1').credits, 0);
  assert.equal((await s.book('u1', 'v1')).body.error, 'INSUFFICIENT_CREDITS');
});

test('[W003] a venue at dailyCapacity is refused', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');            // v1 capacity is 2
  await s.book('u1', 'v1');
  const { status, body } = await s.book('u1', 'v1');
  assert.equal(status, 409);
  assert.equal(body.error, 'VENUE_FULL');
});

test('[W012] a refused full-venue booking leaves the credit untouched', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');
  await s.book('u1', 'v1');
  const before = s.store.users.get('u1').credits;
  await s.book('u1', 'v1');
  assert.equal(s.store.users.get('u1').credits, before, 'a full venue must not cost a credit');
});

test('[W012] a full venue is refused before an unaffordable balance is even looked at', async () => {
  const s = await fresh();
  await s.book('u1', 'v1');
  await s.book('u1', 'v1');
  assert.equal((await s.book('u2', 'v1')).body.error, 'VENUE_FULL'); // capacity checked first
  assert.equal(s.store.users.get('u2').credits, 100);
});

test('[W022] capacity counts only that venue', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 10000; // keep the test about capacity, not balance
  await s.book('u1', 'v1');
  await s.book('u1', 'v1');
  assert.equal((await s.book('u1', 'v2')).status, 201, 'v2 must be unaffected by v1 being full');
});

test('[W022] capacity counts only today, so the next day frees the venue', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 10000; // keep the test about capacity, not balance
  await s.book('u1', 'v1');
  await s.book('u1', 'v1');
  assert.equal((await s.book('u1', 'v1')).body.error, 'VENUE_FULL');
  s.clock.ms += 24 * 60 * 60 * 1000;
  assert.equal((await s.book('u1', 'v1')).status, 201);
});

test('[W014] codes are unique across bookings', async () => {
  const s = await fresh();
  const codes = new Set();
  s.store.users.get('u1').credits = 10000;
  for (let i = 0; i < 5; i++) codes.add((await s.book('u1', 'v2')).body.code);
  assert.equal(codes.size, 5);
});

test('[W009][W023] a bad body is 400 BAD_REQUEST in the standard error shape', async () => {
  const s = await fresh();
  for (const body of [{}, { userId: 'u1' }, { venueId: 'v1' }, { userId: 1, venueId: 'v1' },
                       { userId: '  ', venueId: 'v1' }, { userId: 'u1', venueId: null }]) {
    const r = await s.raw('POST', '/bookings', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, 'BAD_REQUEST');
    assert.equal(typeof r.body.message, 'string');
    assert.deepEqual(Object.keys(r.body).sort(), ['error', 'message']);
  }
});

test('[W010] an unknown user is 404 USER_NOT_FOUND', async () => {
  const s = await fresh();
  const { status, body } = await s.book('nope', 'v1');
  assert.equal(status, 404);
  assert.equal(body.error, 'USER_NOT_FOUND');
});

test('[W011] an unknown venue is 404 VENUE_NOT_FOUND, and is checked after the user', async () => {
  const s = await fresh();
  assert.equal((await s.book('u1', 'nope')).body.error, 'VENUE_NOT_FOUND');
  assert.equal((await s.book('nope', 'nope')).body.error, 'USER_NOT_FOUND');
});

test('[W008] every rejection is logged with its error code, method and path', async () => {
  const s = await fresh();
  await s.book('nope', 'v1');
  assert.ok(s.logs.some((l) => l.includes('USER_NOT_FOUND') && l.includes('POST /bookings')),
    `logs were: ${s.logs.join(' | ')}`);
});

test('[W022] a booking just before and just after UTC midnight land on different days', async () => {
  const s = await fresh(Date.UTC(2026, 0, 15, 23, 59, 30));
  s.store.users.get('u1').credits = 10000;
  await s.book('u1', 'v1');
  await s.book('u1', 'v1');
  assert.equal((await s.book('u1', 'v1')).body.error, 'VENUE_FULL');
  s.clock.ms += 60 * 1000;                      // 00:00:30, a new UTC day
  assert.equal((await s.book('u1', 'v1')).status, 201, 'capacity resets on the UTC day boundary');
});

test('[W022] two bookings inside the same UTC day always share a day, whatever the hour', async () => {
  const s = await fresh(Date.UTC(2026, 0, 15, 0, 0, 1));
  s.store.users.get('u1').credits = 10000;
  await s.book('u1', 'v1');
  s.clock.ms += 23 * 60 * 60 * 1000;            // same UTC date, 23 hours later
  await s.book('u1', 'v1');
  assert.equal((await s.book('u1', 'v1')).body.error, 'VENUE_FULL');
});

test('[W007] parallel bookings on the last affordable credits never over-spend', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 600;        // exactly two v2 visits at 300
  const results = await Promise.all(Array.from({ length: 8 }, () => s.book('u1', 'v2')));
  const ok = results.filter((r) => r.status === 201);
  assert.equal(ok.length, 2, 'exactly two may succeed');
  assert.equal(s.store.users.get('u1').credits, 0);
  assert.equal((await s.user('u1')).body.bookings.length, 2);
});

test('[W014] codes are unguessable: 200 codes, all distinct, all 16 hex chars', async () => {
  const s = await fresh();
  s.store.users.get('u1').credits = 10_000_000;
  s.store.venues.get('v2').dailyCapacity = 1000;  // this test is about codes, not capacity
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const { code } = (await s.book('u1', 'v2')).body;
    assert.match(code, /^[0-9a-f]{16}$/);
    codes.add(code);
  }
  assert.equal(codes.size, 200);
});
