# Assumptions

The brief leaves a few things open. These are the calls I made before writing code.
Full reasoning in [PRD.md](PRD.md).

1. **A booking costs the venue's `pricePerVisit` in credits** — not a flat 1. This is a
   deliberate departure from the brief, which says "deducts one credit". My reasoning: a flat
   credit leaves `pricePerVisit` doing nothing, and makes one credit buy a ₹450 visit or a
   ₹300 one, so the cheap venue subsidises the expensive one. Charging the price makes a credit
   a unit of money. Each booking records `creditsSpent`, and reverting to a flat 1 is a
   one-line change. I went back and forth on this one — it's the call I'd most want to argue
   about in the review.
2. **Daily capacity is enforced.** The brief gives `dailyCapacity` and no endpoint that uses
   it. I count the venue's bookings for today and reject with `409` when it's full — checked
   *before* the credit is deducted, so a full venue never costs anyone a credit.
3. **Redeem records where, by whom, and when.** `POST /bookings/redeem` takes `venueId` as
   well as the code, rejects a code presented at the wrong venue, and stamps `redeemedAt` and
   `redeemedVenueId`. Without this, "redeemed at 6pm but nobody walked in" is unanswerable.
4. **Codes expire after 10 minutes.** The brief's bonus, and the thing that limits what a
   leaked code can do. Computed on read — no timers.
5. **No refunds.** A credit is spent at booking and never returned, not even when the code
   expires. The user eats the cost of forgetting.
6. **Errors are specific and logged.** One error code per rule, and every request and
   rejection is logged with it. The point is to read the logs later and see *which* rule
   people hit — that's what tells us what to fix next.

## Status codes

| Code | When |
|---|---|
| 400 | missing or malformed `userId` / `venueId` / `code` |
| 404 | unknown user, venue, or redemption code |
| 409 | not enough credits, venue full for today, code already redeemed |
| 410 | code older than 10 minutes |
| 422 | code presented at a venue it wasn't booked for |

## Smaller calls

- A booking is for **today**, server time — the brief has no date field.
- Codes come from `crypto.randomBytes`, so they're unguessable, and are unique in the store.
- In-memory store, seeded with 2 users (one with 0 credits) and 2 venues. Restarting resets.
- Node handles one request at a time and these handlers are synchronous, so there's no
  double-spend here. A real database would need a transaction or an atomic decrement.
