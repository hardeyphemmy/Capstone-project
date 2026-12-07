# Build 4 API examples

Start the server with `npm start`. The examples below use `curl.exe` from Windows PowerShell and assume it is running at `http://localhost:3000`. Replace the angle-bracket placeholders with IDs or references returned by earlier calls. `--%` is PowerShell's stop-parsing token; it preserves the JSON quotes for `curl.exe`.

## Contract

- Successful responses use `{ "data": ... }`.
- Errors use `{ "error": { "code": "...", "message": "..." } }`.
- Event and tier creation return `201 Created`; search and state-changing actions return `200 OK`.
- Validation errors return `400`; missing resources return `404`; sold-out, duplicate and invalid-state conflicts return `409`. Invalid JSON content types return `415`, oversized bodies return `413`, and unexpected errors return a generic `500`.
- Monetary values use integer kobo. New events start as drafts; attendee search returns published events only.
- The repository is in memory. All events and bookings are lost when the server process stops.

## Create an event

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events" -H "Content-Type: application/json" -d "{\"title\":\"Community Tech Night\",\"city\":\"Lagos\",\"venue\":\"Civic Hall\",\"date\":\"2027-03-15T18:00:00.000Z\"}"
```

The `data` object contains the new event, including its generated `id`, empty `tiers`, and `publicationStatus: "draft"`.

## Add a ticket tier

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events/<EVENT_ID>/tiers" -H "Content-Type: application/json" -d "{\"name\":\"General\",\"priceKobo\":125000,\"capacity\":100}"
```

The response contains the tier's generated `id`, `priceKobo`, `capacity`, and initial `sold: 0`.

## Publish an event

Publishing does not require the event to have ticket tiers.

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events/<EVENT_ID>/publish"
```

## Search published events

Supported query parameters are `text` or `q`, `city`, `from`, `to`, `minPriceKobo`, `maxPriceKobo`, and `sort`. Date range start is inclusive and end is exclusive. Price bounds are inclusive and match an event when at least one tier is available within the range. Sort values are `date`, `price`, `price-asc`, `price-desc`, and `availability`.

```powershell
curl.exe --% -i "http://localhost:3000/api/events?q=tech%20night&city=Lagos&from=2027-03-01&to=2027-04-01&minPriceKobo=50000&maxPriceKobo=200000&sort=price"
```

The response is `{ "data": [ ...published events... ] }`.

## Book tickets

Bookings are allowed only for published events and require an available tier. Quantities must be whole numbers from 1 through 10.

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events/<EVENT_ID>/bookings" -H "Content-Type: application/json" -d "{\"tierId\":\"<TIER_ID>\",\"quantity\":2}"
```

The response is `201 Created` with a pending booking, generated `reference`, and integer-kobo totals.

## Make a mock payment

This action has no payment credentials or external payment processing. It transitions a pending booking to paid.

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/bookings/<BOOKING_REFERENCE>/pay"
```

The response contains the booking with `status: "paid"`.

## Cancel an unpaid booking

Only pending bookings can be cancelled in this build. Cancellation releases the booking's inventory. Paid-booking cancellation and refunds are later-build work. Use a second booking here; the booking paid in the previous example is no longer pending.

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events/<EVENT_ID>/bookings" -H "Content-Type: application/json" -d "{\"tierId\":\"<TIER_ID>\",\"quantity\":1}"
curl.exe --% -i -X DELETE "http://localhost:3000/api/bookings/<PENDING_BOOKING_REFERENCE>"
```

The response contains the booking with `status: "cancelled"`. A repeated cancellation or payment attempt after cancellation returns `409` with `INVALID_STATE`.

## Example errors

Invalid input:

```powershell
curl.exe --% -i -X POST "http://localhost:3000/api/events" -H "Content-Type: application/json" -d "{\"title\":\"\",\"city\":\"Lagos\",\"venue\":\"Civic Hall\",\"date\":\"2027-03-15\"}"
```

Insufficient inventory returns `409` with code `SOLD_OUT`. Unknown event, tier, or booking identifiers return `404`; unsupported methods on recognized routes return `405` with an `Allow` header. All API errors use the same JSON error envelope.
