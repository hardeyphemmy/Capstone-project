
import test from "node:test";
import assert from "node:assert/strict";
import {
    listEventSummaries 
}from "../src/domain/inventory.js";

// Import the inventory operations being tested.
import {
    createStore,
    createEvent,
    addTier,
    publishEvent,
    bookTickets,
    cancelBooking,
    findBookingByReference
}  from "../src/domain/inventory.js";

// Create a store with one event and one ticket tier for each test.
function setup() {
    const store = createStore();

    const event = createEvent(store, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Tech Hub",
        date: "2027-01-10"
    });

    const tier = addTier(store, event.id, {
        name: "Regular",
        price: 5000,
        capacity: 10
    });

    publishEvent(store, event.id);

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
    assert.strictEqual(tier.sold, 2);
});

// Check that requests over the 10-ticket limit fail without changing inventory.
test("reject bookings above 10 tickets", () => {
    const { store, event, tier } = setup();

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", 11),
        { code: "VALIDATION" }
    );

    assert.strictEqual(tier.sold, 0);
});

// Check that a sold-out booking fails and leaves existing inventory unchanged.
test("reject booking when tickets are sold out without changing inventory", () => {
    const { store, event, tier } = setup();

    bookTickets(store, event.id, tier.id, "David", 8);

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "John", 3),
        { code: "SOLD_OUT" }
    );

    assert.strictEqual(tier.sold, 8);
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

    assert.strictEqual(tier.sold, 0);
    assert.strictEqual(booking.status, "cancelled");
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

    assert.strictEqual(tier.sold, 0);
});
//check and reject an event without a title
test("reject event without a title", () => {
    const store = createStore();

    assert.throws(
        () => createEvent(store, { 
            title: "",
            city: "Osogbo", 
            venue: "City Stadium",
            date: "2027-01-10"
        }),
        { code: "VALIDATION" }
    );
    assert.strictEqual(store.events.size, 0);
}); 

//check and reject an event without a city
test("reject event without a city", () => {
    const store = createStore();

    assert.throws(
        () => createEvent(store, { 
            title: "Music Festival",
            city: "",
            venue: "City Stadium",
            date: "2027-01-10"
        }),
        { code: "VALIDATION" }
    );
    assert.strictEqual(store.events.size, 0);
}); 

//check and reject an event without a venue
test("reject event without a venue", () => {
    const store = createStore();

    assert.throws(
        () => createEvent(store, { 
            title: "Music Festival",
            city: "Osogbo",
            venue: "",
            date: "2027-01-10"
        }),
        { code: "VALIDATION" }
    );
    assert.strictEqual(store.events.size, 0);
}); 

//check and reject an event with an invalid date
test("reject event with an invalid date", () => {
    const store = createStore();

    assert.throws(
        () => createEvent(store, { 
            title: "Music Festival",
            city: "Osogbo",
            venue: "City Stadium",
            date: "2027-02-30"
        }),
        { code: "VALIDATION" }
    );
    assert.strictEqual(store.events.size, 0);
}); 

//new events are draft
test("new events are draft", () => {
    const store = createStore();

    const event = createEvent(store, {
        title: "Music Festival",
        city: "Osogbo",
        venue: "City Stadium",
        date: "2027-01-10"
    });
    assert.strictEqual(event.published, false);
});

//new ticket tier should start with 0 sold tickets
test("new ticket tier starts with 0 sold tickets", () => {
    const { tier } = setup();

    assert.strictEqual(tier.sold, 0);
    assert.strictEqual(tier.capacity - tier.sold, 10);
});

//check and reject decimal ticket price
test("reject decimal ticket price", () => {
    const { store, event } = setup();

    assert.throws(
        () => addTier(store, event.id, {
            name: "VIP",
            price: 5000.50,
            capacity: 10
        }),
        { code: "VALIDATION" }
    );
});

//check and reject capacity below 1
test("reject capacity below one", () => {
    const { store, event } = setup();

    assert.throws(
        () => addTier(store, event.id, {
            name: "VIP",
            price: 5000,
            capacity: 0
        }),
        { code: "VALIDATION" }
    );
});

//check and reject ticket tier for unknown event
test("reject ticket tier for unknown event", () => {
    const { store } = setup();

    assert.throws(
        () => addTier(store, "UNKNOWN_EVENT", {
            name: "VIP",
            price: 5000,
            capacity: 10
        }),
        { code: "NOT_FOUND" }
    );
});

// drafts hidden events from public event listings
test("draft events are hidden from public listings", () => {
    const store  = createStore();

    createEvent(store, {
        title: "Draft Event",
        city: "Osogbo",
        venue: "City Stadium",
        date: "2027-01-10"
    });

    assert.strictEqual(listEventSummaries(store).length, 0);
});

//check and create a pending booking and update the inventory
test("create a pending booking and update inventory", () => {
    const { store, event, tier } = setup();

    // leave only 3 tickets available
    tier.sold = 7;

    const booking = bookTickets(store, event.id, tier.id, "David", 2);

    assert.strictEqual(booking.status, "pending");
    assert.strictEqual(booking.quantity, 2);
    assert.strictEqual(tier.sold, 9);
    assert.strictEqual(tier.capacity - tier.sold, 1);
});

//reject a booking quantity of 0
test("reject a booking quantity of 0", () => {
    const { store, event, tier } = setup();

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", 0),
        { code: "VALIDATION" }
    );

    assert.strictEqual(tier.sold, 0);
});

//reject fractions in booking quantity
test("reject fractions in booking quantity", () => {
    const { store, event, tier } = setup();

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", 2.5),
        { code: "VALIDATION" }
    );

    assert.strictEqual(tier.sold, 0);
});

//reject negative booking quantity
test("reject negative booking quantity", () => {
    const { store, event, tier } = setup();

    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", -1),
        { code: "VALIDATION" }
    );

    assert.strictEqual(tier.sold, 0);
});

//record correct total price in kobo
test("record correct total price in kobo", () => {
    const { store, event, tier } = setup();

    tier.price = 5000; // 5000 kobo = 50.00 naira

    const booking = bookTickets(store, event.id, tier.id, "David", 2);

    assert.strictEqual(booking.totalPricekobo, 10000); // 2 tickets at 5000 kobo each
});

//failed booking does create or change inventory 
test("failed booking does not create or change inventory", () => {
    const { store, event, tier } = setup();

    //sell 9 tickets, leaving only 1 available
    bookTickets(store, event.id, tier.id, "David", 9);

    //record current state
    const soldBefore = tier.sold;
    const bookingsBefore = store.bookings.size;
    const referencesBefore = store.bookingsByReference.size;

    //attempt to book 2 tickets, only 1 is available
    assert.throws(
        () => bookTickets(store, event.id, tier.id, "David", 2),
        { code: "SOLD_OUT" }
    );

    //confim no changes
    assert.strictEqual(tier.sold, soldBefore);
    assert.strictEqual(store.bookings.size, bookingsBefore);
    assert.strictEqual(store.bookingsByReference.size, referencesBefore);

});