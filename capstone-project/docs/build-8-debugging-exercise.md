# Build 8 Debugging Exercise: Waitlist and Booking Lifecycle

## 1. Introduction

This exercise documents real debugging problems encountered while implementing Build 8. The goal was to identify unexpected behaviour, reproduce the problems, trace their root causes, apply corrections and verify that the fixes did not break existing functionality.

The exercise focuses on two waitlist defects discovered during an independent code review.

## 2. Bug One: Listing Waitlist Offers Changed Application State

### Problem

The active waitlist-offer listing endpoint was unexpectedly processing expired offers. This meant that a request intended only to retrieve information could release held tickets and advance the waitlist queue.

### Expected behaviour

A GET request to list active offers should be read-only. It should return the current offer information without changing inventory, offer status or queue progression.

Expired offers should be handled by the dedicated expiry processor.

### Investigation and root cause

During an independent review, the GET handler was found to invoke the offer-expiry processing function.

The problem was that the listing operation combined two different responsibilities:

- Retrieving information for the attendee.
- Processing expired offers and changing booking and inventory state.

This violated the expected behaviour of a read-only listing endpoint.

### Correction

The expiry-processing call was removed from the active-offer listing operation.

Expiry processing remains the responsibility of the scheduled expiry processor. Accepting an expired offer also continues to return an `INVALID_STATE` error without silently changing application state.

### Regression testing

Tests were added to verify that:

- Listing offers does not change an expired offer's status.
- Held inventory remains unchanged when offers are listed.
- Other attendees' offers are not advanced by a listing request.
- The scheduled expiry processor still releases expired holds and advances the queue.
- Attempting to accept an expired offer does not mutate application state.

## 3. Bug Two: Waitlist Quantity Could Exceed Tier Capacity

### Problem

The waitlist joining operation did not reject a requested quantity greater than the total capacity of the selected ticket tier.

This could create an entry that could never receive a compatible offer.

### Expected behaviour

A waitlist request must not exceed the total capacity of the selected ticket tier.

Invalid quantities should be rejected consistently by both the in-memory and SQLite repository implementations.

### Investigation and root cause

The review identified that the joining operation did not enforce the tier-capacity limit before accepting the requested quantity.

The validation therefore allowed an impossible request to enter the queue.

### Correction

Validation was added to both repository implementations.

A request exceeding the tier's total capacity now returns a `VALIDATION` error. Valid quantities continue through the normal FIFO waitlist process.

### Regression testing

Tests were added to verify that:

- Requests exceeding tier capacity are rejected.
- Valid quantities can still join the waitlist.
- In-memory and SQLite implementations behave consistently.
- The HTTP API returns the expected validation error.

## 4. Debugging Method Used

The following approach was used during the investigation:

1. Review the affected implementation and identify unexpected behaviour.
2. Trace the operation responsible for the behaviour.
3. Compare actual behaviour with the intended application rules.
4. Identify the root cause instead of applying a superficial workaround.
5. Make the smallest correction that preserves the existing architecture.
6. Add regression tests to prevent the same defect from returning.
7. Run focused tests and the full test suite.
8. Review the final changes for whitespace and patch errors.

## 5. Verification Results

The following results were recorded after the two waitlist review corrections:

| Verification                                     |     Result |
| ------------------------------------------------ | ---------: |
| Focused waitlist, API and SQLite migration tests |  41 passed |
| Full test suite at that stage                    | 220 passed |
| `git diff --check`                               |     Passed |

A later frontend waitlist integration stage recorded:

- Focused frontend, waitlist API, mock-checkout and event-search tests: 31 passed.
- Full test suite: 221 passed.
- `git diff --check`: passed.

These results are recorded separately because they belong to different verification stages.

## 6. Lessons Learned

This debugging exercise reinforced several important software engineering practices:

- GET endpoints should not unexpectedly perform state-changing operations.
- Business rules such as ticket capacity must be enforced at the appropriate application and repository boundaries.
- In-memory and SQLite implementations should maintain consistent behaviour.
- Regression tests are important because a correction must not introduce new problems.
- Separating responsibilities makes application behaviour easier to understand, test and maintain.

## 7. Conclusion

The two defects were identified through code review, corrected and covered by regression tests. The exercise demonstrates the importance of investigating root causes, maintaining clear separation of responsibilities and verifying fixes through automated tests.
