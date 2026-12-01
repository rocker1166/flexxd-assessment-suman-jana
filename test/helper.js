'use strict';

const { createApp } = require('../src/app');

// One server per test file on an ephemeral port. `clock` lets a test move time.
async function start(startMs = Date.UTC(2026, 0, 15, 10, 0, 0)) {
  const clock = { ms: startMs };
  const logs = [];
  const { app, store } = createApp({ now: () => clock.ms, log: (l) => logs.push(l) });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  return {
    store, clock, logs, base,
    book: (userId, venueId) => call('POST', '/bookings', { userId, venueId }),
    redeem: (code, venueId) => call('POST', '/bookings/redeem', { code, venueId }),
    user: (id) => call('GET', `/users/${id}`),
    raw: call,
    close: () => new Promise((r) => server.close(r)),
  };
}

module.exports = { start, MINUTE: 60 * 1000 };
