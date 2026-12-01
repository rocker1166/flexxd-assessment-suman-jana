# Requirements — wave 1

Frozen list. Anything not here is out of scope for this build. Every line has a test whose
name carries its id. Source: [PRD.md](PRD.md).

| id | requirement |
|---|---|
| W001 | A booking deducts the venue's `pricePerVisit` in credits and records it as `creditsSpent`. |
| W002 | A user whose credits are below the venue's `pricePerVisit` cannot book: `409` `INSUFFICIENT_CREDITS`. |
| W003 | A venue at `dailyCapacity` bookings for today cannot be booked: `409` `VENUE_FULL`. |
| W004 | A redemption code can be redeemed at most once: second attempt `409` `ALREADY_REDEEMED`. |
| W005 | A code presented at a venue it was not booked for is rejected: `422` `WRONG_VENUE`. |
| W006 | A code more than 10 minutes old cannot be redeemed: `410` `CODE_EXPIRED`. |
| W007 | Credits never go below 0, and a rejected booking charges nothing. |
| W008 | Every rejection is logged with its error code, method and path. |
| W009 | `POST /bookings` with a missing or non-string `userId` or `venueId` returns `400` `BAD_REQUEST`. |
| W010 | `POST /bookings` for an unknown user returns `404` `USER_NOT_FOUND`. |
| W011 | `POST /bookings` for an unknown venue returns `404` `VENUE_NOT_FOUND`. |
| W012 | Capacity is checked before the credit is deducted, so a rejected booking at a full venue leaves the user's credits untouched. |
| W013 | A successful booking returns `201` with id, userId, venueId, code, status `active`, createdAt and expiresAt. |
| W014 | Codes are random hex and unique across bookings. |
| W015 | `POST /bookings/redeem` with a missing or non-string `code` or `venueId` returns `400` `BAD_REQUEST`. |
| W016 | An unknown code returns `404` `CODE_NOT_FOUND`. |
| W017 | A successful redeem returns `200` and stamps status `redeemed`, `redeemedAt` and `redeemedVenueId`. |
| W018 | `GET /users/:id` returns id, name, current credits and all bookings, newest first, each with its computed status. |
| W019 | `GET /users/:id` for an unknown user returns `404` `USER_NOT_FOUND`. |
| W020 | An unredeemed booking older than 10 minutes reads as status `expired` without any timer or job. |
| W021 | The `ALREADY_REDEEMED` message states when and at which venue it was first redeemed. |
| W022 | Capacity counts only that venue's bookings and only today's. |
| W023 | Every error body is `{ error, message }` with the error code from the list above. |
| W024 | `expiresAt` is exactly 10 minutes after `createdAt`. |
| W026 | A malformed or non-JSON body returns `400` `BAD_JSON`, and an oversize body `413` `BODY_TOO_LARGE`, both in the standard error shape and both logged. |
| W027 | Extra or prototype-shaped fields in a request body are ignored; a client cannot set its own `status` or grant itself credits. |
| W025 | A redeemed booking stays redeemed after it would have expired, and an expired booking cannot be redeemed later. |
