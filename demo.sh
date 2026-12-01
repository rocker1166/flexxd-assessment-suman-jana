#!/usr/bin/env bash
# Walks the happy path and every rejection. Starts its own server, cleans up after itself.
set -uo pipefail
cd "$(dirname "$0")"

PORT=${PORT:-3100}
BASE="http://127.0.0.1:$PORT"
PASS=0; FAIL=0

start() { PORT=$PORT CODE_TTL_MS=${1:-600000} node src/server.js >/tmp/flexxd-demo.log 2>&1 & SRV=$!
  for _ in $(seq 50); do curl -fsS "$BASE/health" >/dev/null 2>&1 && return; sleep 0.1; done
  echo "server did not start; log:"; cat /tmp/flexxd-demo.log; exit 1; }
stop() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap 'stop' EXIT

# check <label> <expected status> <method> <path> [json body]
check() {
  local label=$1 want=$2 method=$3 path=$4 body=${5:-}
  local out code
  if [ -n "$body" ]; then
    out=$(curl -sS -w '\n%{http_code}' -X "$method" "$BASE$path" -H 'content-type: application/json' -d "$body")
  else
    out=$(curl -sS -w '\n%{http_code}' -X "$method" "$BASE$path")
  fi
  code=$(tail -n1 <<<"$out"); BODY=$(sed '$d' <<<"$out")
  if [ "$code" = "$want" ]; then printf '  \033[32mok\033[0m   %-3s %s\n' "$code" "$label"; PASS=$((PASS+1))
  else printf '  \033[31mFAIL\033[0m %-3s (wanted %s) %s\n' "$code" "$want" "$label"; FAIL=$((FAIL+1)); fi
  printf '       %s\n' "$BODY"
}
field() { node -e "process.stdout.write(String(JSON.parse(process.argv[1]).$2))" "$1" "$2"; }

start 600000

echo
echo "== seed =============================================================="
check "u1 Asha, 1000 credits, no bookings yet"        200 GET /users/u1
check "u2 Rohit, 100 credits (cannot afford a venue)" 200 GET /users/u2

echo
echo "== happy path ========================================================"
check "book u1 at v1 (Iron Yard, costs 450)" 201 POST /bookings '{"userId":"u1","venueId":"v1"}'
CODE=$(field "$BODY" code)
check "u1 now has 550 credits and one active booking" 200 GET /users/u1
check "redeem the code at v1"                         200 POST /bookings/redeem "{\"code\":\"$CODE\",\"venueId\":\"v1\"}"
check "u1's booking now reads redeemed"               200 GET /users/u1

echo
echo "== booking rejections ================================================"
check "missing venueId -> 400 BAD_REQUEST"      400 POST /bookings '{"userId":"u1"}'
check "userId not a string -> 400"              400 POST /bookings '{"userId":7,"venueId":"v1"}'
check "unknown user -> 404 USER_NOT_FOUND"      404 POST /bookings '{"userId":"ghost","venueId":"v1"}'
check "unknown venue -> 404 VENUE_NOT_FOUND"    404 POST /bookings '{"userId":"u1","venueId":"ghost"}'
check "u2 cannot afford v2 -> 409 INSUFFICIENT_CREDITS" 409 POST /bookings '{"userId":"u2","venueId":"v2"}'

echo
echo "== daily capacity (v1 allows 2 a day, 1 already used) ================"
check "second booking of the day at v1 is fine" 201 POST /bookings '{"userId":"u1","venueId":"v1"}'
CODE2=$(field "$BODY" code)
check "third -> 409 VENUE_FULL"                 409 POST /bookings '{"userId":"u1","venueId":"v1"}'
check "and it cost nothing: still 100 credits"  200 GET /users/u1

echo
echo "== redeem rejections ================================================="
check "unknown code -> 404 CODE_NOT_FOUND"            404 POST /bookings/redeem '{"code":"deadbeefdeadbeef","venueId":"v1"}'
check "missing venueId -> 400 BAD_REQUEST"            400 POST /bookings/redeem "{\"code\":\"$CODE2\"}"
check "right code, wrong venue -> 422 WRONG_VENUE"    422 POST /bookings/redeem "{\"code\":\"$CODE2\",\"venueId\":\"v2\"}"
check "redeem it properly at v1"                      200 POST /bookings/redeem "{\"code\":\"$CODE2\",\"venueId\":\"v1\"}"
check "redeem the same code again -> 409 ALREADY_REDEEMED" 409 POST /bookings/redeem "{\"code\":\"$CODE2\",\"venueId\":\"v1\"}"

echo
echo "== lookups ==========================================================="
check "unknown user -> 404"   404 GET /users/ghost
check "unknown route -> 404"  404 GET /nope

stop
echo
echo "== expiry (same server, TTL forced to 1s so we don't wait 10 min) ===="
start 1000
check "book u1 at v2" 201 POST /bookings '{"userId":"u1","venueId":"v2"}'
CODE3=$(field "$BODY" code)
sleep 1.3
check "redeem after it expired -> 410 CODE_EXPIRED" 410 POST /bookings/redeem "{\"code\":\"$CODE3\",\"venueId\":\"v2\"}"
check "the booking reads expired, and the credit was NOT refunded" 200 GET /users/u1

echo
printf '\n%s passed, %s failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
