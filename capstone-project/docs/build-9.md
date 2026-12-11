# Build 9: Signed Tickets, Staff Check-In and Security

## 1. Introduction

Build 9 completes the ticket validation and event check-in workflow. It introduces signed QR ticket tokens, persistent ticket records, authenticated staff check-in and additional application security controls.

The implementation builds on the existing booking, payment, authentication and SQLite architecture.

## 2. Ticket Lifecycle

Each ticket has a defined lifecycle:

- `valid`: the ticket has been issued and can be checked in.
- `checked_in`: the ticket has already been used for entry.
- `revoked`: the ticket has been invalidated, such as after a paid booking is cancelled and refunded.

Invalid state transitions are rejected by the ticket domain logic.

Tickets are issued automatically when a booking is successfully paid. Issuance is idempotent so repeating a payment request does not create additional tickets.

## 3. Signed QR Tickets

Each issued ticket receives a QR token protected by an HMAC-SHA256 signature.

The signing secret must contain at least 32 bytes. The application verifies ticket tokens before accepting check-in requests and uses timing-safe signature comparison.

A forged or invalid signature is rejected. Ticket status is also checked, so a previously checked-in or revoked ticket cannot be used again.

The signing secret must be configured securely through the environment. It must not be committed to source control or exposed to users.

## 4. Ticket Persistence

Ticket storage is supported by both the in-memory and SQLite repositories.

SQLite schema migration version 6 introduces the tickets table and indexes for retrieving tickets by booking reference and attendee.

Ticket records are associated with their booking, attendee, event and ticket tier.

## 5. Attendee Ticket Access

Authenticated attendees can retrieve their own tickets through:

`GET /api/tickets/mine`

The route enforces attendee access and does not expose another attendee's tickets.

## 6. Staff Check-In

Authenticated staff submit a ticket QR token through:

`POST /api/tickets/check-in`

The route requires a valid authenticated session and CSRF protection.

The service verifies the signature, confirms that the ticket exists and remains valid, checks that its booking is paid, and performs the state transition inside a repository transaction.

Repeated and simultaneous scans are protected against. Only one successful check-in can occur for a ticket.

The staff response does not expose the QR token.

## 7. Refund and Ticket Revocation

When a paid booking is cancelled and refunded, its valid tickets are revoked within the cancellation transaction.

This prevents refunded tickets from remaining usable for event entry.

## 8. Security Headers

The application applies shared security headers to health, API, static-file and error responses.

The headers include:

- Content Security Policy (CSP).
- `X-Content-Type-Options: nosniff`.
- `X-Frame-Options: DENY`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy` restricting camera, microphone and geolocation access.

The Content Security Policy restricts scripts and other resources to the configured trusted sources.

## 9. API Rate Limiting

API requests are protected by a configurable rate limiter.

The limiter:

- Enforces a request limit within a configurable time window.
- Returns HTTP 429 when the limit is exceeded.
- Includes a `Retry-After` response header.
- Uses bounded client tracking and removes expired entries when capacity is reached.

The health endpoint and static-file requests are excluded from API rate limiting.

## 10. Automated Testing

Build 9 includes tests for ticket transitions, signature generation and verification, ticket issuance, ticket ownership, staff authorization, repeated scans, simultaneous scans, refunds, security headers and rate limiting.

The GitHub Actions workflow at `.github/workflows/ci.yml` is configured to run the test suite on pushes and pull requests.

## 11. Verification Results

The local verification completed with:

- Ticket domain tests: 7 passed.
- Ticket-signature tests: 7 passed.
- Ticket-service tests: 10 passed.
- Ticket API integration test: 1 passed.
- Rate-limiter unit tests: 6 passed.
- Rate-limiter API integration test: 1 passed.
- Server security-header tests: 15 passed.
- Full test suite: 260 passed, 0 failed, 0 skipped.
- Relevant JavaScript syntax checks: passed.

The workflow has been created locally. A successful remote GitHub Actions run remains to be verified.

## 12. Build Outcome

Build 9 adds the ticket issuance and validation workflow, staff check-in, ticket revocation and additional application security controls.

The local automated test suite passes. Remote CI verification and the complete browser demonstration remain outstanding verification tasks.
