# AI Assistance Log

## Project: Event Booking System
## Build: 2 – Search, Sorting and Automated Testing

### 1. AI Assistance: Event Creation and Validation (S02)

**Prompt:**  
Help implement event creation with validation. An organizer should be able to create an event with a title, city, venue and valid date. New events should remain unpublished drafts.

**AI Output:**  
Provided guidance on validating event details, generating unique event IDs, creating event objects and storing them in a Map.

**What was wrong or needed improvement:**  
Date validation needed to ensure that the supplied calendar date was a real date, not just a string matching the expected format.

**Changes I made:**  
Implemented validation for required event details and real calendar dates. New events are saved with `published: false` and an empty ticket-tier Map.

---

### 2. AI Assistance: Ticket Tier Creation (S03)

**Prompt:**  
Help implement ticket-tier creation with price and capacity validation.

**AI Output:**  
Provided guidance on checking event existence, validating ticket-tier details and creating ticket-tier objects.

**What was wrong or needed improvement:**  
The implementation needed to reject invalid prices, non-integer capacities and capacities below one.

**Changes I made:**  
Added validation for ticket-tier names, whole-number prices and positive integer capacities. New tiers start with zero tickets sold.

---

### 3. AI Assistance: Event Publishing and Unpublishing (S04)

**Prompt:**  
Help implement functions that allow organizers to publish and unpublish events.

**AI Output:**  
Provided guidance on `publishEvent()`, `unpublishEvent()` and `listEventSummaries()`.

**What was wrong or needed improvement:**  
An event without ticket tiers must not be published. Unpublished events must also be excluded from the public event listing.

**Changes I made:**  
Implemented publishing and unpublishing functions. Added an `INVALID_STATE` error when an event has no ticket tiers. Updated event summaries to hide unpublished events by default.

---

### 4. AI Assistance: Event Search, Filtering and Sorting (S05)

**Prompt:**  
Help implement event searching, filtering and sorting using a stable merge sort algorithm without modifying the original event list.

**AI Output:**  
Provided guidance on text search, city filtering, date-range filtering, maximum ticket-price filtering, availability filtering and sorting by date, price and availability.

**What was wrong or needed improvement:**  
The date validation and date sorting logic needed additional checks. Same-day events also needed to follow the title-order acceptance criterion.

**Changes I made:**  
Implemented `filterEvents()`, `sortEvents()` and `searchEvents()`. Used my own stable merge sort implementation. Added validation for invalid dates and prices, and ensured that sorting returns a new array without changing the original list.

---

### 5. AI Assistance: Ticket Booking and Capacity Validation (S06)

**Prompt:**  
Help implement ticket booking with quantity validation, capacity checks and booking-price calculation.

**AI Output:**  
Provided guidance on validating booking quantities, checking available tickets and ensuring failed bookings do not change inventory.

**What was wrong or needed improvement:**  
The booking object initially did not contain the expected total-price property. The failed-booking test also needed to verify that inventory and booking records remained unchanged.

**Changes I made:**  
Added `totalPriceKobo` to the booking object. Ensured that available ticket inventory is updated only after validation succeeds. Added tests for invalid quantities, sold-out events and failed bookings that must not modify inventory.

---

### 6. AI Assistance: Automated Testing (S16)

**Prompt:**  
Help write automated tests using Node.js built-in `node:test` and `node:assert/strict`.

**AI Output:**  
Provided examples of testing successful operations, validation errors, edge cases and expected application behaviour.

**What was wrong or needed improvement:**  
Some tests initially failed because of incorrect import paths, missing properties and syntax errors.

**Changes I made:**  
Corrected import paths, fixed the booking total-price property and resolved syntax errors. Added automated tests for event creation, ticket tiers, publishing, searching, sorting and booking.

---

## Build 2 Reflection

During Build 2, I learned how to:

1. Validate user input before saving data.
2. Create and manage events and ticket tiers using JavaScript Maps.
3. Publish and unpublish events.
4. Search and filter events using multiple criteria.
5. Implement a stable merge sort algorithm.
6. Understand why sorting should not mutate the original array.
7. Write automated tests using Node.js `node:test`.
8. Test error handling and edge cases.
9. Protect ticket inventory when a booking fails.

**Testing:** `npm test`

**Final test result:** To be updated after running the complete test suite.

**Personal responsibility:** I reviewed the AI-generated suggestions, corrected errors and tested the implementation to understand how the code works.