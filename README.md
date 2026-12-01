# Pay-per-visit booking service

Take-home for Flexxd. A member with visit credits books a visit at a venue, gets a redemption
code, and redeems it at the venue when they show up.

Plain JavaScript, Node + Express, in-memory store. No database, no TypeScript, one dependency.

```bash
npm install
npm run verify     # 51 tests + 32 curl checks — the one command that proves the flow
npm start          # http://localhost:3000 — Swagger UI, click through the whole API
```

## Start here

If you're reviewing this and want the short path:

| | |
|---|---|
| **The decisions** | [ASSUMPTIONS.md](ASSUMPTIONS.md) — what the brief didn't say and what I chose |
| **The spec** | [PRD.md](PRD.md) — objects, states, rules, the loopholes I found and what I did about each |
| **The code** | [src/app.js](src/app.js) — all three endpoints, ~140 lines |
| **Proof** | `npm run verify`, or [demo.sh](demo.sh) to read the flow as curl |
| **Click it** | `npm start` → http://localhost:3000 |

Everything else — [API.md](API.md), [REQUIREMENTS.md](REQUIREMENTS.md) — is reference.

```
src/app.js        the three endpoints, validation order, error contract
src/store.js      seed data: 2 users, 2 venues
test/             51 tests, each tagged with the requirement id it proves
demo.sh           32 curl checks, asserts status AND error code
public/           OpenAPI spec + Swagger UI
```

## Run it

```bash
npm install
npm test           # 51 tests, tagged with the requirement ids in REQUIREMENTS.md
npm run demo       # 32 curl checks: happy path + every rejection, incl. expiry
npm run verify     # both
npm start          # http://localhost:3000 -> Swagger UI
```

Every test name carries a requirement id, so `[W006] exactly at expiresAt the code still
redeems; one ms later it does not` maps to a line in [REQUIREMENTS.md](REQUIREMENTS.md).

`npm run demo` starts and stops its own server and prints every request with its status, so it
doubles as a written walkthrough. It asserts the error code, not just the HTTP status — a demo
that checks only `404` would pass with `USER_NOT_FOUND` and `VENUE_NOT_FOUND` swapped. For the
last section it forces the code TTL to 1 second rather than waiting ten minutes.

## Clicking through it

`npm start`, then **http://localhost:3000** — Swagger UI generated from
[public/openapi.json](public/openapi.json), with Try-it-out live against the running server.
Each endpoint has prefilled examples for its rejection paths (Rohit can't afford a venue; book
`v1` three times for `VENUE_FULL`).

To see a redemption: book a visit, copy the `code` out of the response, paste it into
`POST /bookings/redeem` with the same `venueId`. A different venue gives `422`, sending it
twice gives `409`.

## Data

| | |
|---|---|
| **User** | `id`, `name`, `credits` |
| **Venue** | `id`, `name`, `pricePerVisit` (charged per booking), `dailyCapacity` |
| **Booking** | `id`, `userId`, `venueId`, `code`, `creditsSpent`, `status`, `createdAt`, `expiresAt`, `redeemedAt`, `redeemedVenueId` |

Seeded with 2 users — Asha on 1000 credits and Rohit on 100, who can't afford either venue, so
the rejection path needs no setup — and 2 venues at 450 and 300 credits a visit. The store is
in memory, so restarting the server wipes it.

## Endpoints

### `POST /bookings`

Body `{ userId, venueId }`. Charges the venue's `pricePerVisit` in credits, creates a booking
with a random redemption code that expires in 10 minutes, returns the booking.

Rejects: `400` bad body · `404` unknown user or venue · `409` venue already at `dailyCapacity`
for today · `409` credits below the venue's price.

Capacity is checked **before** the credit is spent, so a full venue never costs anyone a
credit. That ordering is the kind of thing a fast build gets wrong, and it costs a real user a
real credit at a venue that was never going to let them in.

### `POST /bookings/redeem`

Body `{ code, venueId }`. Marks the booking redeemed, stamping who redeemed it, where, and
when. Returns the booking.

Rejects: `400` bad body · `404` unknown code · `409` already redeemed · `410` code older than
10 minutes · `422` code presented at the wrong venue.

`venueId` is required. The brief asks only for the code; requiring the venue is the cheapest
thing that makes a redemption answerable afterwards.

### `GET /users/:id`

The user with their current credits and all their bookings, newest first, each with its status
computed at read time. `404` if unknown.

Every error body is `{ error, message }` — a stable machine code plus a human sentence — and
every rejection is logged with that code, so the logs show which rule people actually hit.

## Assumptions

In [ASSUMPTIONS.md](ASSUMPTIONS.md); full spec and loophole list in [PRD.md](PRD.md). The short
version: a booking costs the venue's `pricePerVisit` (a deliberate departure from the brief's
"one credit" — reasoning in both files), `dailyCapacity` is enforced, codes expire in 10
minutes, and a redemption records where, by whom, and when.

## "A code was redeemed at 6pm but nobody walked in"

The scenario from the brief. With what's here:

- look the booking up by `code` → `userId`, `venueId`, `createdAt`, `expiresAt`, `redeemedAt`,
  `redeemedVenueId`;
- `redeemedVenueId` vs `venueId` says whether it was redeemed at *that* gym;
- `redeemedAt − createdAt` says how fast, which is the tell: a code booked and redeemed seconds
  apart is someone testing codes, not a member arriving;
- the rejection log shows failed attempts — a scan looks like a run of `CODE_NOT_FOUND`.

**What it cannot tell you is who stood at the counter.** No identity is proven at redemption.
That's the honest limit of a bearer code.

## The weak spot: redemption is a bearer code

Whoever holds the code can redeem it. The code alone is no proof that a human walked through
the door. Binding redemption to a `venueId` and stamping `redeemedAt` narrows it and gives an
audit trail, but it doesn't close it — nothing here authenticates the venue, so a leaked code
plus the right venue id still redeems.

It's worse than that, and worth saying plainly: **`GET /users/:id` needs no auth and returns
every live code along with the venue it's for.** Guess `u1` and you can redeem that user's
visits. The `venueId` check buys nothing when the same response tells you the venue. Auth is
the fix, and it's first on the list below.

**The right fix is check-in, not a code.** The member scans a QR displayed at the venue (or
venue staff scan the member's), the app sends the scan with the device's location, and the
server only redeems when the location matches the venue and the QR is a short-lived rotating
token rather than a static string. That makes the proof "this person was physically here at
this time" instead of "someone knows a string".

## Not built

Deliberate, not forgotten:

- **Auth** — no login, for members or venue staff. Every endpoint trusts the ids it's given,
  and `GET /users/:id` leaks live codes to anyone. First thing I'd add.
- **Persistence** — in-memory store. A real one needs a database and a transaction around the
  credit deduction; right now safety rests on Node handling one request at a time, which holds
  for one process and would not survive a second.
- **Buying credits** — they're charged but never topped up. That's payments, not booking.
- **Cancellations and refunds** — a credit is spent at booking and never returned, not even
  when the code expires.
- **A venue timezone** — "today" is the UTC date, so capacity resets at 05:30 in Mumbai.
- **QR + location check-in** — described above; the shape the real system should take.

Order I'd build them: auth → QR check-in → persistence → refunds.
