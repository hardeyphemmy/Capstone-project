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
    Services --> Data[src/data/<br/>repository interfaces]
    Data --> SQLite[src/data/sqlite-repository.js]
    SQLite --> Store[(SQLite database)]
    Data -. injected in tests .-> Memory[src/data/in-memory-repository.js]
    App --> Static[Allow-listed static frontend files]
    Routes --> Responses[src/http/responses.js<br/>HTTP response helpers]
    App --> Responses
```

The server startup file creates the Node HTTP server and reads the configured port. The application handles API dispatch before static serving and retains the static-file allowlist and filesystem protections. The router matches the request path and method; route handlers translate HTTP requests into service calls. Services coordinate application workflows and repository access, while domain modules own reusable business rules and state transitions.

The current `/health` flow is `scripts/dev-server.js` → `src/server/app.js` → `src/http/router.js` → `src/routes/health.js` → `src/services/health-service.js` → `src/http/responses.js`. Event and booking API requests use the event/booking route handlers and services, domain rules, and `src/data/in-memory-repository.js`. Static requests are served directly by the application from the existing public allowlist.

The development server uses `SQLiteRepository` and stores events, ticket tiers, and bookings in the database path configured by `TICKETING_DB_PATH` (default: `data/event-ticketing.sqlite`). The repository uses parameterized SQL, foreign keys, inventory checks, and unique booking references. The in-memory repository remains available for isolated tests and other injected applications.

Booking creation, payment, and cancellation run within repository transactions. SQLite booking transactions use `BEGIN IMMEDIATE`; ticket reservation additionally uses a conditional update that succeeds only when the requested quantity fits the current capacity. The booking row and inventory update commit together or roll back together. The database adapter remains separate from routes, services, and domain validation.

### SQLite schema migrations

The SQLite schema is versioned with `PRAGMA user_version`. Existing Build 5 databases are version 0. Before changing a version 0 database, startup validates the expected Build 5 tables, columns, strictness, keys, foreign keys, uniqueness and checks, and rejects unexpected views, triggers or explicit indexes. SQLite internal auto-indexes are excluded from this check. Fresh database table creation and migrations run together under `BEGIN IMMEDIATE`. Migration 1 creates a strict `users` table and adds nullable `events.owner_id` and `bookings.attendee_id` foreign keys plus lookup indexes. Migration 2 adds nullable user profile fields and a strict persistent `sessions` table with expiry/revocation data, a CSRF-token hash and lookup indexes. The version is committed with the schema changes so any failure rolls back the full initialization and can safely be retried. Unsupported or incompatible schemas fail startup rather than being silently reinterpreted.

The SQLite and in-memory repositories expose matching user and session operations. Public user lookup and creation return only profile fields; password hashes are excluded. The internal `findUserCredentialsByEmail` lookup returns the stored password hash for future authentication-service use and must not be used for public responses. Session records are internal persistence data and store a hash rather than a raw CSRF token. Existing event and booking rows retain null ownership; migration never assigns legacy records to a user. Password hashing, token signing, authentication and authorization workflows, refunds, and frontend API integration are not part of this database foundation.

### Password hashing utility

`src/security/passwords.js` provides asynchronous password hashing and verification using Node's built-in `scrypt`. Its versioned `scrypt$v1` encoding includes the fixed cost parameters, a random 16-byte salt, and a 64-byte derived key. The utility accepts passwords from 8 characters through 1024 UTF-8 bytes without trimming or normalizing them. Unsupported or malformed stored encodings fail verification; this utility does not implement account or session workflows.

`src/services/signup-service.js` validates public signup profiles, permits only attendee and organizer roles, hashes the supplied password before repository creation, and returns a public user mapping. Signup input ownership and identity fields are ignored; user IDs are generated by the repository.

`src/services/login-service.js` normalizes email through the user domain, validates candidate passwords, retrieves private credentials from the repository, and verifies them with the password utility. Credential failures share a generic `INVALID_CREDENTIALS` error, and successful results are reduced to the public user mapping. The service does not issue sessions or tokens.

`src/services/session-service.js` creates repository-backed sessions that expire after 12 hours. It returns the generated session ID and raw CSRF token only during creation; the repository stores only the token's SHA-256 hash. Session validation checks expiry, revocation and user existence, and returns public user data with safe session timestamps. CSRF validation uses a timing-safe hash comparison. HTTP cookies, tokens, routes and middleware remain separate work.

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
