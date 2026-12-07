# Build 4 API examples

Start the server with `npm start`. The examples below use `curl.exe` from Windows PowerShell and assume it is running at `http://localhost:3000`. Replace the angle-bracket placeholders with IDs or references returned by earlier calls. `--%` is PowerShell's stop-parsing token; it preserves the JSON quotes for `curl.exe`.

## Contract

- Successful responses use `{ "data": ... }`.
- Errors use `{ "error": { "code": "...", "message": "..." } }`.
- Event and tier creation return `201 Created`; search and state-changing actions return `200 OK`.
- Validation errors return `400`; missing resources return `404`; sold-out, duplicate and invalid-state conflicts return `409`. Missing or invalid authentication returns `401`; wrong-role or wrong-owner actions return `403 FORBIDDEN`. Invalid CSRF tokens return `403`. Invalid JSON content types return `415`, oversized bodies return `413`, and unexpected errors return a generic `500`.
- Monetary values use integer kobo. New events start as drafts; attendee search returns published events only.
- `npm start` uses SQLite at `data/event-ticketing.sqlite` unless `TICKETING_DB_PATH` is set. Events, bookings and sessions persist across server restarts.

## Sign up

Public signup accepts `attendee` and `organizer` roles. Organizers must provide an `organization`; public signup cannot create staff accounts. The server generates the user ID and ignores client-supplied ownership fields.

```powershell
curl.exe --% -i -c auth-cookies.txt -X POST "http://localhost:3000/api/auth/signup" -H "Content-Type: application/json" -d "{\"role\":\"attendee\",\"fullName\":\"Ada Obi\",\"email\":\"ada@example.com\",\"password\":\"Correct Horse 7!\"}"
```

The `201 Created` response contains `{ "data": { "user": ..., "csrfToken": "..." } }`. The session ID is set in an `HttpOnly; SameSite=Lax` cookie and is not included in the response body. The CSRF token is returned in the response body for use in the `X-CSRF-Token` header; only its hash is stored server-side. The session cookie is marked `Secure` when the request uses HTTPS.

All authenticated state-changing requests require the current session's CSRF token in `X-CSRF-Token`. Public `GET` and `HEAD` requests do not require a CSRF token.

## Log in

```powershell
curl.exe --% -i -c auth-cookies.txt -X POST "http://localhost:3000/api/auth/login" -H "Content-Type: application/json" -d "{\"email\":\"ada@example.com\",\"password\":\"Correct Horse 7!\"}"
```

Successful login returns the public user and CSRF token, and replaces the session cookie. Unknown email, incorrect password and malformed stored password hashes share the `401 INVALID_CREDENTIALS` response.

## Get the current user

```powershell
curl.exe --% -i -b auth-cookies.txt "http://localhost:3000/api/auth/me"
```

An active session returns `{ "data": { "user": ..., "session": { "createdAt": "...", "expiresAt": "..." } } }`. Missing, invalid, expired or revoked sessions return `401 INVALID_SESSION`. Public event browsing and `/health` remain accessible without authentication.

## Log out

Copy the `csrfToken` returned by signup or login into the request header:

```powershell
curl.exe --% -i -b auth-cookies.txt -X POST "http://localhost:3000/api/auth/logout" -H "X-CSRF-Token: <CSRF_TOKEN>"
```

Logout requires a valid session and CSRF token. Success revokes the session and expires the session cookie. A missing or incorrect CSRF token returns `403 INVALID_CSRF_TOKEN`. Authentication responses use `Cache-Control: no-store`.

## Create an event

Only organizers can create and manage events. To create an organizer account, save its session cookie separately from the attendee cookie:

```powershell
curl.exe --% -i -c organizer-cookies.txt -X POST "http://localhost:3000/api/auth/signup" -H "Content-Type: application/json" -d "{\"role\":\"organizer\",\"fullName\":\"Ada Obi\",\"email\":\"organizer@example.com\",\"password\":\"Correct Horse 7!\",\"organization\":\"BuildHaus\"}"
```

```powershell
curl.exe --% -i -b organizer-cookies.txt -X POST "http://localhost:3000/api/events" -H "Content-Type: application/json" -H "X-CSRF-Token: <ORGANIZER_CSRF_TOKEN>" -d "{\"title\":\"Community Tech Night\",\"city\":\"Lagos\",\"venue\":\"Civic Hall\",\"date\":\"2027-03-15T18:00:00.000Z\"}"
```

The `data` object contains the new event, including its generated `id`, empty `tiers`, `publicationStatus: "draft"`, and session-derived owner. Any `ownerId` in the request body is ignored.

## Add a ticket tier

```powershell
curl.exe --% -i -b organizer-cookies.txt -X POST "http://localhost:3000/api/events/<EVENT_ID>/tiers" -H "Content-Type: application/json" -H "X-CSRF-Token: <ORGANIZER_CSRF_TOKEN>" -d "{\"name\":\"General\",\"priceKobo\":125000,\"capacity\":100}"
```

The response contains the tier's generated `id`, `priceKobo`, `capacity`, and initial `sold: 0`.

## Publish an event

Publishing does not require the event to have ticket tiers.

```powershell
curl.exe --% -i -b organizer-cookies.txt -X POST "http://localhost:3000/api/events/<EVENT_ID>/publish" -H "X-CSRF-Token: <ORGANIZER_CSRF_TOKEN>"
```

Only the event's owning organizer can add tiers or publish it. Legacy published events remain visible in search, but cannot be managed.

## Search published events

Supported query parameters are `text` or `q`, `city`, `from`, `to`, `minPriceKobo`, `maxPriceKobo`, and `sort`. Date range start is inclusive and end is exclusive. Price bounds are inclusive and match an event when at least one tier is available within the range. Sort values are `date`, `price`, `price-asc`, `price-desc`, and `availability`.

```powershell
curl.exe --% -i "http://localhost:3000/api/events?q=tech%20night&city=Lagos&from=2027-03-01&to=2027-04-01&minPriceKobo=50000&maxPriceKobo=200000&sort=price"
```

The response is `{ "data": [ ...published events... ] }`.

## Book tickets

Bookings require an authenticated attendee, a published event and an available tier. Quantities must be whole numbers from 1 through 10. The attendee ID is taken from the session; request-body ownership fields are ignored.

```powershell
curl.exe --% -i -b auth-cookies.txt -X POST "http://localhost:3000/api/events/<EVENT_ID>/bookings" -H "Content-Type: application/json" -H "X-CSRF-Token: <ATTENDEE_CSRF_TOKEN>" -d "{\"tierId\":\"<TIER_ID>\",\"quantity\":2}"
```

The response is `201 Created` with a pending booking, generated `reference`, and integer-kobo totals.

## My tickets

The attendee's private booking list is available at `/api/bookings/mine`; a booking reference does not grant access to another attendee's booking.

```powershell
curl.exe --% -i -b auth-cookies.txt "http://localhost:3000/api/bookings/mine"
curl.exe --% -i -b auth-cookies.txt "http://localhost:3000/api/bookings/<BOOKING_REFERENCE>"
```

## Make a mock payment

This action has no payment credentials or external payment processing. It transitions a pending booking to paid.

```powershell
curl.exe --% -i -b auth-cookies.txt -X POST "http://localhost:3000/api/bookings/<BOOKING_REFERENCE>/pay" -H "X-CSRF-Token: <ATTENDEE_CSRF_TOKEN>"
```

The response contains the booking with `status: "paid"`.

## Cancel an unpaid booking

Only pending bookings can be cancelled in this build. Cancellation releases the booking's inventory. Paid-booking cancellation and refunds are later-build work. Use a second booking here; the booking paid in the previous example is no longer pending.

```powershell
curl.exe --% -i -b auth-cookies.txt -X POST "http://localhost:3000/api/events/<EVENT_ID>/bookings" -H "Content-Type: application/json" -H "X-CSRF-Token: <ATTENDEE_CSRF_TOKEN>" -d "{\"tierId\":\"<TIER_ID>\",\"quantity\":1}"
curl.exe --% -i -b auth-cookies.txt -X DELETE "http://localhost:3000/api/bookings/<PENDING_BOOKING_REFERENCE>" -H "X-CSRF-Token: <ATTENDEE_CSRF_TOKEN>"
```

The response contains the booking with `status: "cancelled"`. A repeated cancellation or payment attempt after cancellation returns `409` with `INVALID_STATE`.

## Example errors

Invalid input:

```powershell
curl.exe --% -i -b organizer-cookies.txt -X POST "http://localhost:3000/api/events" -H "Content-Type: application/json" -H "X-CSRF-Token: <ORGANIZER_CSRF_TOKEN>" -d "{\"title\":\"\",\"city\":\"Lagos\",\"venue\":\"Civic Hall\",\"date\":\"2027-03-15\"}"
```

Insufficient inventory returns `409` with code `SOLD_OUT`. Unknown event, tier, or booking identifiers return `404`; unsupported methods on recognized routes return `405` with an `Allow` header. All API errors use the same JSON error envelope.
