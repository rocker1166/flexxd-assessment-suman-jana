# Pay-per-visit booking service

Take-home for Flexxd. A user with visit credits books a visit at a venue, gets a redemption
code, and redeems it at the venue when they show up.

Plain JavaScript, Node + Express, in-memory store. No database.

## Run

```bash
npm install
npm test           # 51 tests, tagged with the requirement ids in REQUIREMENTS.md
npm run demo       # 32 curl checks: happy path + every rejection, incl. expiry
npm run verify     # both, the one command that proves the flow
npm start          # http://localhost:3000 -> Swagger UI
```

## Clicking through it

`npm start` then open **http://localhost:3000** — Swagger UI, generated from
[public/openapi.json](public/openapi.json), with Try-it-out live against the running server.
Every endpoint, every error code, and prefilled examples for each rejection (Rohit can't afford
a venue; book `v1` three times for `VENUE_FULL`).

To see a redemption: book a visit, copy the `code` out of the response, paste it into
`POST /bookings/redeem` with the same `venueId`. A different venue gives `422`, sending it twice
gives `409`.


`npm run demo` starts and stops its own server and prints every request with its status, so it
doubles as the walkthrough. It forces the code TTL to 1 second for the last section rather than
waiting ten minutes.

## Data

| | |
|---|---|
| **User** | `id`, `name`, `credits` |
| **Venue** | `id`, `name`, `pricePerVisit` (charged per booking), `dailyCapacity` |
| **Booking** | `id`, `userId`, `venueId`, `code`, `creditsSpent`, `status`, `createdAt`, `expiresAt`, `redeemedAt`, `redeemedVenueId` |

Seeded with 2 users — Asha on 1000 credits and Rohit on 100, who can't afford either venue, so
the rejection path needs no setup — and 2 venues at 450 and 300 credits a visit. The store is in memory, so restarting the server wipes it.

## Endpoints

### `POST /bookings`

Body `{ userId, venueId }`. Charges the venue's `pricePerVisit` in credits, creates a booking
with a random redemption code that expires in 10 minutes, returns the booking.

Rejects: `400` bad body · `404` unknown user or venue · `409` venue already at `dailyCapacity`
for today · `409` credits below the venue's price. Capacity is checked before the credit is spent, so a full
venue never costs anyone a credit.

### `POST /bookings/redeem`

Body `{ code, venueId }`. Marks the booking redeemed, stamping who redeemed it, where, and
when. Returns the booking.

Rejects: `400` bad body · `404` unknown code · `409` already redeemed · `410` code older than
10 minutes · `422` code presented at the wrong venue.

### `GET /users/:id`

The user with their current credits and all their bookings. `404` if unknown.

## Assumptions

In [ASSUMPTIONS.md](ASSUMPTIONS.md), with the full spec, the loophole list and the frozen
requirement ids in [PRD.md](PRD.md) and [REQUIREMENTS.md](REQUIREMENTS.md). The short version:
a booking costs the venue's `pricePerVisit` (a deliberate departure from the brief's "one
credit" — reasoning in both files), `dailyCapacity` is enforced, codes expire in 10 minutes,
and a redemption records where, by whom, and when.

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

- **Buying credits** — they're charged but never topped up. That's payments, not booking.
- **Cancellations and refunds** — a credit is spent at booking and never returned.
- **Persistence** — in-memory store; a real one needs a database and a transaction around the
  credit deduction.
- **Auth** — no login, for either members or venue staff. Every endpoint trusts the ids it's
  given, and `GET /users/:id` leaks live codes to anyone. First thing I'd add.
- **A venue timezone** — "today" is the UTC date, so capacity resets at 05:30 in Mumbai.
- **QR + location check-in** — described above; the shape the real system should take.
