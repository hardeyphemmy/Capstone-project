import { DomainError } from "./errors.js";

// All valid booking states.
export const BOOKING_STATES = Object.freeze([
    "pending",
    "paid",
    "checked_in",
    "refunded",
    "cancelled"
]);

// Define the allowed transitions between booking states.
export const BOOKING_TRANSITIONS = Object.freeze({
    pending: Object.freeze(["paid", "cancelled"]),
    paid: Object.freeze(["checked_in", "refunded", "cancelled"]),
    checked_in: Object.freeze([]),
    refunded: Object.freeze([]),
    cancelled: Object.freeze([])
});

// Check whether a transition is allowed.
export function canTransition(from, to) {
    const allowedTransitions = BOOKING_TRANSITIONS[from];

    if (!allowedTransitions) {
        return false;
    }

    return allowedTransitions.includes(to);
}

// Validate a transition and throw an error if it is not allowed.
export function assertTransition(from, to) {
    if (!BOOKING_STATES.includes(from)) {
        throw new DomainError(
            `Unknown booking state: ${from}`,
            "INVALID_TRANSITION"
        );
    }

    if (!BOOKING_STATES.includes(to)) {
        throw new DomainError(
            `Unknown booking state: ${to}`,
            "INVALID_TRANSITION"
        );
    }

    if (!canTransition(from, to)) {
        throw new DomainError(
            `Cannot transition booking from ${from} to ${to}`,
            "INVALID_TRANSITION"
        );
    }

    return true;
}

//change a booking's status if the transition is valid.
export function transitionBooking(booking, newStatus) {
    if (!booking || typeof booking !== "object" || !booking.status) {
        throw new DomainError(
            "Invalid booking object",
            "VALIDATION"
        );
    }

    assertTransition(booking.status, newStatus);

    booking.status = newStatus;

    return booking;
}