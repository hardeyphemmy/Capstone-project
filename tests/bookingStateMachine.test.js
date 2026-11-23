import test from "node:test";
import assert from "node:assert/strict";

import {
    BOOKING_STATES,
    BOOKING_TRANSITIONS,
    canTransition,
    assertTransition,
    transitionBooking
} from "../src/domain/bookingStateMachine.js";

test("pending booking can become paid", () => {
    assert.equal(canTransition("pending", "paid"), true);
});

test("pending booking can become cancelled", () => {
    assert.equal(canTransition("pending", "cancelled"), true);
});

test("paid booking can become checked in", () => {
    assert.equal(canTransition("paid", "checked_in"), true);
});

test("paid booking can become refunded", () => {
    assert.equal(canTransition("paid", "refunded"), true);
});

test("cancelled booking cannot become paid", () => {
    assert.equal(canTransition("cancelled", "paid"), false);
});

test ("paid booking can become cancelled", () => {
    assert.equal(canTransition("paid", "cancelled"), true);
});


test("transitionBooking changes booking status", () => {
    const booking = {
        id: "B001",
        status: "pending"
    };

    transitionBooking(booking, "paid");

    assert.equal(booking.status, "paid");
});

test ("all illegal transitions throw INVALID_TRANSITION", () => {
    for (const from of BOOKING_STATES) {
        for (const to of BOOKING_STATES) {
            if (!BOOKING_TRANSITIONS[from].includes(to)) {
                assert.equal(canTransition(from, to), false);

                assert.throws(
                    () => assertTransition(from, to),
                    (error) => {
                        assert.equal(error.code, "INVALID_TRANSITION");
                        return true;
                    }
                );
            }
        }
    }
});

test("invalid transition throws INVALID_TRANSITION", () => {
    const booking = {
        id: "B001",
        status: "cancelled"
    };

    assert.throws(
        () => transitionBooking(booking, "paid"),
        { code: "INVALID_TRANSITION" }
    );
});