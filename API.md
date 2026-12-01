# API

Base `http://localhost:3000`. JSON in, JSON out.
Every error: `{ "error": "<CODE>", "message": "<sentence>" }`.

## POST /bookings
`{ "userId": "u1", "venueId": "v1" }`

`201` → `{ id, userId, venueId, code, creditsSpent, status: "active", createdAt, expiresAt, redeemedAt: null, redeemedVenueId: null }`

| Status | error | When |
|---|---|---|
| 400 | `BAD_REQUEST` | `userId` or `venueId` missing / not a non-empty string |
| 404 | `USER_NOT_FOUND` | no such user |
| 404 | `VENUE_NOT_FOUND` | no such venue |
| 409 | `VENUE_FULL` | venue already has `dailyCapacity` bookings created today |
| 409 | `INSUFFICIENT_CREDITS` | user's credits are below the venue's `pricePerVisit` |

Checked in that order. Capacity before credits, so a full venue never costs a credit.

A booking costs the venue's `pricePerVisit` in credits, recorded on the booking as
`creditsSpent`.

## POST /bookings/redeem
`{ "code": "ab12…", "venueId": "v1" }`

`200` → the booking, `status: "redeemed"`, with `redeemedAt` and `redeemedVenueId` set.

| Status | error | When |
|---|---|---|
| 400 | `BAD_REQUEST` | `code` or `venueId` missing / not a non-empty string |
| 404 | `CODE_NOT_FOUND` | no booking with that code |
| 409 | `ALREADY_REDEEMED` | already redeemed; message names when and where |
| 410 | `CODE_EXPIRED` | more than 10 minutes past `createdAt` |
| 422 | `WRONG_VENUE` | code was booked for a different venue |

## GET /users/:id
`200` → `{ id, name, credits, bookings: [...] }`, newest first, each booking's `status` computed
at read time.

| Status | error | When |
|---|---|---|
| 404 | `USER_NOT_FOUND` | no such user |

## Bodies that never reach a handler

| Status | error | When |
|---|---|---|
| 400 | `BAD_JSON` | body is not valid JSON |
| 413 | `BODY_TOO_LARGE` | body over 100 KB |
| 500 | `INTERNAL_ERROR` | unexpected failure |

These go through the same error shape and the same log line as everything else.

## GET /health
`200` → `{ ok: true }`
