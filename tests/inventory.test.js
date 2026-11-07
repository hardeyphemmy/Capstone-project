
import test from "node:test";
import assert from "node:assert/strict";
import DomainError from "../src/errors.js";


// Import the inventory operations being tested.
import {
    createStore,
    createEvent,
    addTier,
    bookTickets,
    cancelBooking,
    findBookingByReference
}  from "../src/inventory.js";

// Create a store with one event and one ticket tier for each test.
function setup() {
    const store = createStore();

    const event = createEvent(store, {
        title: "JavaScript Training",
        city: "Osogbo",
        date: "2027-01-10"
    });

    const tier = addTier(store, event.id, {
        name: "Regular",
        price: 5000,
        capacity: 10
    });

    return { store, event, tier };
}

// Check that an event can be created with the expected details.
test("create an event", () => {
    const { event } = setup();

    assert.strictEqual(event.title, "JavaScript Training");
});

// Check that a successful booking records tickets and updates inventory.
test("book tickets successfully", () => {
    const { store, event, tier } = setup();

    const booking = bookTickets(
        store,
        event.id,
        tier.id,
        "David",
        2
    );

    assert.strictEqual(booking.quantity, 2);
    assert.strictEqual(tier.booked, 2);
});

// Check that requests over the 10-ticket limit fail without changing inventory.
test("reject bookings above 10 tickets", () => {
    const { store, event, tier } = setup();

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", 11),
        { code: "VALIDATION" }
    );

    assert.strictEqual(tier.booked, 0);
});

// Check that a sold-out booking fails and leaves existing inventory unchanged.
test("reject booking when tickets are sold out without changing inventory", () => {
    const { store, event, tier } = setup();

    bookTickets(store, event.id, tier.id, "David", 8);

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "John", 3),
        { code: "SOLD_OUT" }
    );

    assert.strictEqual(tier.booked, 8);
});

// Check that a booking can be retrieved using its reference.
test("find booking by reference", () => {
    const { store, event, tier } = setup();

    const booking = bookTickets(
        store,
        event.id,
        tier.id,
        "David",
        2
    );

    const found = findBookingByReference(store, booking.reference);

    assert.strictEqual(found.id, booking.id);
});

// Check that cancellation marks the booking and releases its reserved tickets.
test("cancelling a booking releases tickets", () => {
    const { store, event, tier } = setup();

    const booking = bookTickets(
        store,
        event.id,
        tier.id,
        "David",
        3
    );

    cancelBooking(store, booking.reference);

    assert.strictEqual(tier.booked, 0);
    assert.strictEqual(booking.status, "CANCELLED");
});

// Check that cancelling an already-cancelled booking fails without releasing tickets again.
test("cannot cancel a booking twice", () => {
    const { store, event, tier } = setup();

    const booking = bookTickets(
        store,
        event.id,
        tier.id,
        "David",
        2
    );

    cancelBooking(store, booking.reference);

    assert.throws(
        () => cancelBooking(store, booking.reference),
        { code: "INVALID_STATE" }
    );

    assert.strictEqual(tier.booked, 0);
});