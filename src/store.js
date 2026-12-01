'use strict';

// 10 minutes. Overridable only so demo.sh can show expiry without waiting ten minutes.
const CODE_TTL_MS = Number(process.env.CODE_TTL_MS) || 10 * 60 * 1000;

// Fresh objects per call so tests get an isolated store.
function seed() {
  return {
    users: new Map([
      ['u1', { id: 'u1', name: 'Asha Mehta', credits: 1000 }],
      // 100 on purpose: cannot afford any venue, so the rejection path needs no setup
      ['u2', { id: 'u2', name: 'Rohit Sen', credits: 100 }],
    ]),
    venues: new Map([
      ['v1', { id: 'v1', name: 'Iron Yard Bandra', pricePerVisit: 450, dailyCapacity: 2 }],
      ['v2', { id: 'v2', name: 'Flexxd Powai', pricePerVisit: 300, dailyCapacity: 50 }],
    ]),
    bookings: [],
    byCode: new Map(),
  };
}

module.exports = { seed, CODE_TTL_MS };
