# Product Backlog: User Stories

Each Build is one sprint. The "Build" column says which build finishes the story end to end (rules, API and screen where it applies). Several stories are touched in more than one build.

## Roles

| Role | Does |
|---|---|
| Organizer | Creates, edits and publishes events and ticket tiers |
| Attendee | Browses, books, pays, cancels, joins waitlists |
| Staff | Checks people in at the door |

## Backlog

| ID | As a... | I want to... | So that... | Priority | Build |
|---|---|---|---|---|---|
| S01 | visitor | sign up and log in | my bookings are private | Must | 7 |
| S02 | organizer | create an event with title, city, venue and date | people can find it | Must | 2 (rules), 4 (API), 7 (screen) |
| S03 | organizer | add ticket tiers with a price and capacity | I can sell different kinds of ticket | Must | 2, 4, 7 |
| S04 | organizer | publish and unpublish an event | I control when it goes public | Must | 2, 4, 7 |
| S05 | attendee | search, filter and sort published events | I can find one I like | Must | 2, 4, 6 |
| S06 | attendee | book a number of tickets from a tier | I get a place | Must | 2, 4, 6 |
| S07 | attendee | pay for a booking (mock payment) | the booking is confirmed | Must | 4, 6 |
| S08 | attendee | be certain the last ticket is sold to only one person | nobody turns up to a full event | Must | 5 |
| S09 | attendee | cancel a booking and get a refund by the policy | I am not stuck if plans change | Must | 8 |
| S10 | attendee | have unpaid bookings expire | seats are not locked forever | Must | 8 |
| S11 | attendee | join a waitlist for a sold-out tier | I can still get a seat if one frees up | Should | 8 |
| S12 | attendee | be offered a freed seat, in order, for a limited time | the process is fair | Should | 8 |
| S13 | attendee | see only my own bookings | my data is private | Must | 7 |
| S14 | staff | scan a ticket's QR code at the door | I can admit the right people | Must | 9 |
| S15 | staff | have forged and repeated scans rejected | nobody gets in twice or with a fake | Must | 9 |
| S16 | team | run automated tests on every push | we notice breakage early | Should | 2 to 9 |

**Stretch:** organizer sales dashboard, per-seat tickets, promo codes, waitlist notifications, partial refunds, organizer cancels the whole event.

## Build 2 acceptance criteria

### S02: Create an event

- **Given** a title, city, venue and valid ISO date
  **When** an organizer creates an event
  **Then** the event stores those values and starts with publication status `draft`.
- **Given** a missing required value or an impossible calendar date
  **When** an organizer creates an event
  **Then** the domain rejects it with `VALIDATION`.

### S03: Add ticket tiers

- **Given** a valid event
  **When** an organizer adds a ticket tier with a name, non-negative integer `priceKobo` and positive integer capacity
  **Then** the tier is attached to that event with zero tickets sold.
- **Given** invalid tier values or a duplicate tier ID on the event
  **When** an organizer adds the tier
  **Then** the domain rejects it with `VALIDATION` or `DUPLICATE_TIER`, without changing the event's tiers.

### S04: Publish and unpublish an event

- **Given** a new draft or unpublished event
  **When** an organizer publishes it
  **Then** its publication status becomes `published` and attendee search can return it.
- **Given** a published event
  **When** an organizer unpublishes it
  **Then** its status becomes `unpublished` and attendee search no longer returns it.
- **Given** an already published event or an event that is not published
  **When** an invalid repeated publish or unpublish is attempted
  **Then** the domain rejects the transition with `INVALID_STATE` and leaves the event unchanged.

### S05: Search, filter and sort published events

- **Given** published events
  **When** an attendee searches text
  **Then** matching is case-insensitive across available title, summary, category, city, venue and organizer-name fields, and every search term must match.
- **Given** city, start-date, end-date, minimum-price or maximum-price criteria
  **When** an attendee searches
  **Then** city matches without case sensitivity, the start date is inclusive, the end date is exclusive, and price bounds are inclusive integer kobo; an event matches a price range when at least one available tier is in range.
- **Given** matching published events
  **When** an attendee sorts by date, price or availability
  **Then** results are earliest first, cheapest available tier first or most remaining tickets first, respectively; equal values retain input order.
- **Given** any search, filter or sort request
  **When** results are returned
  **Then** the original event array and its event/tier objects are unchanged, and events without an explicit `published` status are not returned by attendee search.

### S16: Automated tests (Build 2 portion)

- **Given** the repository test suite
  **When** a developer runs `npm test`
  **Then** Node's built-in test runner executes the automated tests and exits successfully when they pass.
- **Later work:** Build 9 adds CI that runs the tests automatically on every push.

## Build 6 acceptance criteria

### S05: Browse, filter and sort mock events

- **Given** the sample event data
  **When** an attendee opens Home or Explore
  **Then** the existing event cards, search, filters and sorting continue to work without calling the backend API.
- **Given** an event card
  **When** an attendee opens it
  **Then** the event details and available ticket tiers are shown.

### S06: Select tickets and hold a mock checkout

- **Given** a tier with enough tickets available
  **When** an attendee selects quantities and starts checkout
  **Then** a pending mock booking shows the event, selected ticket lines, integer-kobo total and a five-minute countdown.
- **Given** a sold-out tier or a quantity greater than the remaining inventory
  **When** an attendee tries to book it
  **Then** the selection or booking is rejected and inventory is not changed.
- **Given** a pending checkout whose countdown reaches zero
  **When** the checkout expires
  **Then** it cannot be paid and its reserved mock inventory is released exactly once.

### S07: Pay using a mock card

- **Given** a pending checkout before expiry
  **When** an attendee submits `4242 4242 4242 4242`
  **Then** the mock payment succeeds and a confirmation is shown; no real payment is processed.
- **Given** a pending checkout before expiry
  **When** an attendee submits `4000 0000 0000 0002`
  **Then** an accessible decline message is shown, the pending checkout and inventory hold remain, and the attendee can retry.
- **Given** either mock card flow
  **Then** card details are used only to choose a deterministic demo outcome and are not saved or sent to the backend.

## Acceptance criteria for later-build stories

### S06: Book tickets

- **Given** a published event with 3 seats left in General
  **When** an attendee books 2
  **Then** a pending booking is created for 2 seats, priced in integer kobo, and 1 seat is left.
- **Given** 1 seat left
  **When** an attendee books 2
  **Then** the booking is rejected with `SOLD_OUT` and nothing changes.
- **Given** any tier
  **When** the quantity is 0, negative, fractional or more than 10
  **Then** the request is rejected with `VALIDATION`.

### S08: Last ticket (finished in Build 5)

- **Given** exactly 1 seat left
  **When** 50 attendees try to book it at the same moment
  **Then** exactly 1 booking succeeds, 49 get `SOLD_OUT`, and seats sold never exceeds capacity.

### S09: Cancel and refund

- **Given** a paid booking and an event 10 days away
  **When** the attendee cancels
  **Then** 100% is refunded and the seats are released once.
- **Given** an event 3 days away **Then** 50% is refunded.
- **Given** an event 1 day away **Then** nothing is refunded, but the seats are still released.
- **Given** a booking that is already cancelled or refunded
  **When** the attendee cancels again
  **Then** the request is rejected and the seats are not released a second time.

### S12: Waitlist offers

- **Given** three people on the waitlist in order A, B, C
  **When** a seat is freed
  **Then** A (not B or C) is offered it, and the seat is held for A.
- **Given** A does not accept in time
  **When** the offer expires
  **Then** the seat passes to B.
- **Given** an attendee views an event with a sold-out tier
  **When** they select a quantity and join the waitlist
  **Then** the page reports whether they joined or received an immediate offer, and handles authentication, duplicate-entry and validation errors clearly.
- **Given** an attendee has active offers
  **When** they view their waitlist offers
  **Then** each offer shows its event, ticket tier, quantity, active status and a countdown; accepting creates a pending booking in the existing checkout flow.
- **Given** an offer countdown reaches zero in the browser
  **When** the attendee tries to accept
  **Then** the backend enforces the deadline, and merely listing offers does not mutate offer or inventory state.

### S15: Check-in

- **Given** a QR code that was edited or made up **Then** it is rejected as invalid.
- **Given** a valid code that has already been scanned **Then** it is rejected as a duplicate and shows when it was first used.
- **Given** a booking that was refunded or cancelled **Then** its code is rejected.

## Definition of done (every story)

1. The rule works and has at least one test, including an edge case.
2. It is reachable the way a user would reach it (API, and screen where it applies).
3. The AI log has an entry for anything the AI got wrong.
4. It is merged through a pull request.
