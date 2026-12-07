# Architecture and booking lifecycle

## Layered architecture

```mermaid
flowchart TD
    Client[Browser or HTTP client] --> Bootstrap[scripts/dev-server.js<br/>server startup]
    Bootstrap --> App[src/server/app.js<br/>HTTP application]
    App --> Router[src/http/router.js<br/>API route and method dispatch]
    Router --> Routes[src/routes/<br/>request handlers]
    Routes --> Services[src/services/<br/>application workflows]
    Services --> Domain[src/domain/<br/>business rules]
    Domain -. future repository boundary .-> Data[src/data/<br/>data access]
    Data -. Build 4 in-memory; Build 5 SQLite .-> Store[(Persistent or in-memory store)]
    App --> Static[Allow-listed static frontend files]
    Routes --> Responses[src/http/responses.js<br/>HTTP response helpers]
    App --> Responses
```

The server startup file creates the Node HTTP server and reads the configured port. The application handles API dispatch before static serving and retains the static-file allowlist and filesystem protections. The router matches the request path and method; route handlers translate HTTP requests into service calls. Services coordinate application workflows, while domain modules own reusable business rules and state transitions.

The current `/health` flow is `scripts/dev-server.js` → `src/server/app.js` → `src/http/router.js` → `src/routes/health.js` → `src/services/health-service.js` → `src/http/responses.js`. Static requests are served directly by the application from the existing public allowlist.

The `src/data/` layer is a planned boundary, not an implemented module yet. Build 4 introduces in-memory data access; Build 5 moves persistence to SQLite. No Build 4 API routes are added in Build 3.

## Booking lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: createBooking
    pending --> paid: payment accepted
    pending --> cancelled: cancelBooking
    pending --> expired: expiry rule

    note right of paid
        Cancelling paid bookings is not supported in Build 3.
        Attempt: INVALID_STATE; booking remains paid.
    end note
    note right of cancelled
        Paying or cancelling again is rejected with INVALID_STATE.
        Booking remains cancelled.
    end note
    note right of expired
        Paying or cancelling is rejected with INVALID_STATE.
        Booking remains expired.
    end note
```

`src/domain/booking-state-machine.js` defines the states and allowed transitions. It performs state changes only after validating the current state, target state and writable status field. Rejected transitions throw `DomainError` with code `INVALID_STATE` and leave the booking unchanged.

The `paid` and `expired` transitions describe domain state changes only; payment processing and expiry scheduling are not implemented here. Paid-booking cancellation and refund rules remain Build 8 work.
