import DomainError from "./errors.js";
import { newId, newReference } from "./ids.js";
import Queue from "./waitlist.js";


// Create an empty in-memory store for events, bookings, and waitlists.
function createStore() {
    return {
        events: new Map(),
        bookings: new Map(),
        bookingsByReference: new Map(),
        waitlists: new Map()
    };
}

// Validate the required event fields, save the event, and return it.
 function createEvent(store, details) {
    if (!details || !details.title || !details.city || !details.date) {
        throw new DomainError("Invalid event details", "VALIDATION");
    }

    const event = {
        id: newId(),
        title: details.title,
        description: details.description || "",
        city: details.city,
        date: details.date,
        tiers: new Map()
    };

    store.events.set(event.id, event);

    return event;
}

// Validate a ticket tier, attach it to an existing event, and return it.
function addTier(store, eventId, tierDetails) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    if (
        !tierDetails ||
        !tierDetails.name ||
        !Number.isInteger(tierDetails.price) ||
        tierDetails.price < 0 ||
        !Number.isInteger(tierDetails.capacity) ||
        tierDetails.capacity <= 0
    ) {
        throw new DomainError("Invalid ticket tier details", "VALIDATION");
    }

    const tier = {
        id: newId(),
        name: tierDetails.name,
        price: tierDetails.price,
        capacity: tierDetails.capacity,
        booked: 0
    };

    event.tiers.set(tier.id, tier);

    return tier;
}

// Validate the requested quantity and attendee, reserve seats, and record the booking.
function bookTickets(store, eventId, tierId, attendeeName, quantity) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new DomainError(
            "You can book between 1 and 10 tickets",
            "VALIDATION"
        );
    }

    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    const tier = event.tiers.get(tierId);

    if (!tier) {
        throw new DomainError("Ticket tier not found", "NOT_FOUND");
    }

    if (tier.capacity - tier.booked < quantity) {
        throw new DomainError("Not enough tickets available", "SOLD_OUT");
    }

    if (typeof attendeeName !== "string" || !attendeeName.trim()) {
        throw new DomainError("Attendee name is required", "VALIDATION");
    }

    // Change inventory only after all validations pass.
    tier.booked += quantity;

    const booking = {
        id: newId(),
        reference: newReference(),
        eventId: eventId,
        tierId: tierId,
        attendeeName: attendeeName.trim(),
        quantity: quantity,
        status: "CONFIRMED"
    };

    // Index the booking by both its internal ID and customer-facing reference.
    store.bookings.set(booking.id, booking);
    store.bookingsByReference.set(booking.reference, booking);

    return booking;
}

// Look up a booking by its reference or throw if no booking matches.
function findBookingByReference(store, reference) {
    const booking = store.bookingsByReference.get(reference);

    if (!booking) {
        throw new DomainError("Booking not found", "NOT_FOUND");
    }

    return booking;
}

// Cancel an active booking and return its tickets to the tier's available inventory.
function cancelBooking(store, reference) {
    const booking = findBookingByReference(store, reference);

    if (booking.status === "CANCELLED") {
        throw new DomainError(
            "Booking has already been cancelled",
            "INVALID_STATE"
        );
    }

    const event = store.events.get(booking.eventId);
    const tier = event.tiers.get(booking.tierId);

    // Release the seats reserved by this booking.
    tier.booked -= booking.quantity;

    booking.status = "CANCELLED";

    return booking;
}

// Add an attendee to an event's FIFO waitlist, creating the queue if needed.
function joinWaitlist(store, eventId, attendee) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    if (typeof attendee !== "string" || !attendee.trim()) {
        throw new DomainError("Attendee name is required", "VALIDATION");
    }

    // Create a queue for this event the first time someone joins its waitlist.
    if (!store.waitlists.has(eventId)) {
        store.waitlists.set(eventId, new Queue());
    }

    const entry = {
        id: newId(),
        attendeeName: attendee.trim()
    };

    store.waitlists.get(eventId).enqueue(entry);

    return entry;
}

// Export the store and booking operations for use by other modules.
export{
    createStore,
    createEvent,
    addTier,
    bookTickets,
    cancelBooking,
    findBookingByReference,
    joinWaitlist
};