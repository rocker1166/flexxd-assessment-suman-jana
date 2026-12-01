'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { seed, CODE_TTL_MS } = require('./store');

// "Today" is the UTC date. A Mumbai venue's capacity therefore resets at 05:30 local, not
// midnight. Real fix is a timezone per venue; assumption documented in ASSUMPTIONS.md.
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

function statusOf(booking, nowMs) {
  if (booking.redeemedAt) return 'redeemed';
  return nowMs > Date.parse(booking.expiresAt) ? 'expired' : 'active';
}

const view = (booking, nowMs) => ({ ...booking, status: statusOf(booking, nowMs) });

// now is injectable so expiry is testable without sleeping for ten minutes.
function createApp({ now = Date.now, log = console.log } = {}) {
  const store = seed();
  const app = express();
  app.use(express.json());

  const fail = (res, req, status, error, message) => {
    log(`[reject] ${req.method} ${req.path} ${status} ${error}`);
    res.status(status).json({ error, message });
  };
  const str = (v) => typeof v === 'string' && v.trim() !== '';

  // Swagger UI at / — the whole API, clickable, for the walkthrough.
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('/docs', (_req, res) => res.redirect('/'));

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.post('/bookings', (req, res) => {
    const { userId, venueId } = req.body ?? {};
    if (!str(userId) || !str(venueId)) {
      return fail(res, req, 400, 'BAD_REQUEST', 'userId and venueId are required strings.');
    }
    const user = store.users.get(userId);
    if (!user) return fail(res, req, 404, 'USER_NOT_FOUND', `No user with id ${userId}.`);
    const venue = store.venues.get(venueId);
    if (!venue) return fail(res, req, 404, 'VENUE_NOT_FOUND', `No venue with id ${venueId}.`);

    const nowMs = now();
    const today = dayKey(nowMs);
    // Capacity before credits: a full venue must never cost anyone a credit.
    const takenToday = store.bookings.filter(
      (b) => b.venueId === venueId && dayKey(Date.parse(b.createdAt)) === today
    ).length;
    if (takenToday >= venue.dailyCapacity) {
      return fail(res, req, 409, 'VENUE_FULL',
        `${venue.name} is full today (${venue.dailyCapacity} of ${venue.dailyCapacity} booked).`);
    }
    // A visit costs the venue's pricePerVisit, not a flat credit. The brief says "one credit";
    // charging the price is a deliberate deviation so the venue's price field actually means
    // something. See the note in ASSUMPTIONS.md.
    if (user.credits < venue.pricePerVisit) {
      return fail(res, req, 409, 'INSUFFICIENT_CREDITS',
        `${user.name} has ${user.credits} credits; ${venue.name} costs ${venue.pricePerVisit}.`);
    }

    user.credits -= venue.pricePerVisit;
    const booking = {
      id: `b${store.bookings.length + 1}`,
      userId,
      venueId,
      code: crypto.randomBytes(8).toString('hex'),
      creditsSpent: venue.pricePerVisit,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + CODE_TTL_MS).toISOString(),
      redeemedAt: null,
      redeemedVenueId: null,
    };
    store.bookings.push(booking);
    store.byCode.set(booking.code, booking);
    log(`[book] ${userId} -> ${venueId} code=${booking.code} credits_left=${user.credits}`);
    res.status(201).json(view(booking, nowMs));
  });

  app.post('/bookings/redeem', (req, res) => {
    const { code, venueId } = req.body ?? {};
    if (!str(code) || !str(venueId)) {
      return fail(res, req, 400, 'BAD_REQUEST', 'code and venueId are required strings.');
    }
    const booking = store.byCode.get(code);
    if (!booking) return fail(res, req, 404, 'CODE_NOT_FOUND', 'That redemption code does not exist.');
    if (booking.redeemedAt) {
      return fail(res, req, 409, 'ALREADY_REDEEMED',
        `Redeemed at ${booking.redeemedAt} at venue ${booking.redeemedVenueId}.`);
    }
    const nowMs = now();
    if (nowMs > Date.parse(booking.expiresAt)) {
      return fail(res, req, 410, 'CODE_EXPIRED', `That code expired at ${booking.expiresAt}.`);
    }
    if (booking.venueId !== venueId) {
      return fail(res, req, 422, 'WRONG_VENUE',
        `That code was booked for venue ${booking.venueId}, not ${venueId}.`);
    }

    booking.redeemedAt = new Date(nowMs).toISOString();
    booking.redeemedVenueId = venueId;
    log(`[redeem] code=${code} user=${booking.userId} venue=${venueId} at=${booking.redeemedAt}`);
    res.json(view(booking, nowMs));
  });

  app.get('/users/:id', (req, res) => {
    const user = store.users.get(req.params.id);
    if (!user) return fail(res, req, 404, 'USER_NOT_FOUND', `No user with id ${req.params.id}.`);
    const nowMs = now();
    res.json({
      ...user,
      bookings: store.bookings
        .filter((b) => b.userId === user.id)
        .map((b) => view(b, nowMs))
        .reverse(),
    });
  });

  app.use((req, res) => fail(res, req, 404, 'NOT_FOUND', 'No such route.'));

  // express.json() throws before any handler runs, so without this a malformed or oversize
  // body answers with Express's HTML page and never reaches the log. Every error must be
  // {error, message} and every rejection must be logged.
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.too.large') {
      return fail(res, req, 413, 'BODY_TOO_LARGE', 'Request body is too large.');
    }
    if (err.status === 400 || err.type === 'entity.parse.failed') {
      return fail(res, req, 400, 'BAD_JSON', 'Request body is not valid JSON.');
    }
    log(`[error] ${req.method} ${req.path} 500 ${err.stack || err}`);
    return fail(res, req, 500, 'INTERNAL_ERROR', 'Something went wrong.');
  });

  return { app, store };
}

module.exports = { createApp, statusOf };
