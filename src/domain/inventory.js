import DomainError from "./errors.js";
import { newId, newReference } from "../domain/ids.js";
import Queue from "./waitlist.js";

// Create an empty in-memory store.
function createStore() {
    return {
        events: new Map(),
        bookings: new Map(),
        bookingsByReference: new Map(),
        waitlists: new Map()
    };
}

// Validate and create an event.
function createEvent(store, details) {
    if (
        !details ||
        typeof details.title !== "string" ||
        !details.title.trim() ||
        typeof details.city !== "string" ||
        !details.city.trim() ||
        typeof details.venue !== "string" ||
        !details.venue.trim()
    ) {
        throw new DomainError(
            "Event title, city, and venue are required",
            "VALIDATION"
        );
    }
        // Validate that the date is a real date.
    if (
        typeof details.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(details.date)
    ) {
        throw new DomainError("Invalid event date", "VALIDATION");
    }

    //validate the actual calendar date.
    const [year, month, day] = details.date.slice(0, 10).split("-").map(Number);

    const validDate = new Date(Date.UTC(year, month - 1, day));

    if (
        validDate.getUTCFullYear() !== year ||
        validDate.getUTCMonth() !== month - 1 ||
        validDate.getUTCDate() !== day
    ) {
        throw new DomainError("Invalid event date", "VALIDATION");
    }

        //crate the event only after all validations pass.
    const event = {
        id: newId(),
        title: details.title.trim(),
        description: details.description || "",
        venue: details.venue.trim(),
        city: details.city.trim(),
        date: details.date,
        published: false,
        tiers: new Map()
    };

    store.events.set(event.id, event);

    return event;
}

// Add a ticket tier to an existing event.
function addTier(store, eventId, tierDetails) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    if (
        !tierDetails ||
        typeof tierDetails.name !== "string" ||
        !tierDetails.name.trim() ||
        !Number.isInteger(tierDetails.price) ||
        tierDetails.price < 0 ||
        !Number.isInteger(tierDetails.capacity) ||
        tierDetails.capacity < 1
    ) {
        throw new DomainError(
            "Invalid ticket tier details",
            "VALIDATION"
        );
    }

    const tier = {
        id: newId(),
        name: tierDetails.name.trim(),
        price: tierDetails.price,
        capacity: tierDetails.capacity,
        sold: 0
    };

    event.tiers.set(tier.id, tier);

    return tier;
}

// Publish an event.
function publishEvent(store, eventId) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    if (event.tiers.size === 0) {
        throw new DomainError(
            "An event must have at least one ticket tier",
            "INVALID_STATE"
        );
    }

    event.published = true;

    return event;
}

// Unpublish an event.
function unpublishEvent(store, eventId) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    event.published = false;

    return event;
}

// Return event summaries.
function listEventSummaries(store, { publishedOnly = true } = {}) {
    const events = [];

    for (const event of store.events.values()) {
        if (publishedOnly && !event.published) {
            continue;
        }

        events.push({
            id: event.id,
            title: event.title,
            description: event.description,
            venue: event.venue,
            city: event.city,
            date: event.date,
            published: event.published,
            tiers: Array.from(event.tiers.values()).map(tier => ({
                id: tier.id,
                name: tier.name,
                price: tier.price,
                capacity: tier.capacity,
                sold: tier.sold,
                available: tier.capacity - tier.sold
            }))
        });
    }

    return events;
}

// Book tickets.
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

    if (!event.published) {
        throw new DomainError(
            "Cannot book an unpublished event",
            "INVALID_STATE"
        );
    }

    const tier = event.tiers.get(tierId);

    if (!tier) {
        throw new DomainError("Ticket tier not found", "NOT_FOUND");
    }

    if (typeof attendeeName !== "string" || !attendeeName.trim()) {
        throw new DomainError("Attendee name is required", "VALIDATION");
    }

    if (tier.capacity - tier.sold < quantity) {
        throw new DomainError(
            "Not enough tickets available",
            "SOLD_OUT"
        );
    }

    // Only update inventory after all validations pass.
    tier.sold += quantity;

    const booking = {
        id: newId(),
        reference: newReference(),
        eventId,
        tierId,
        attendeeName: attendeeName.trim(),
        quantity,
        totalPricekobo: tier.price * quantity,
        status: "pending"
    };

    store.bookings.set(booking.id, booking);
    store.bookingsByReference.set(booking.reference, booking);

    return booking;
}

// Find a booking by its reference.
function findBookingByReference(store, reference) {
    const booking = store.bookingsByReference.get(reference);

    if (!booking) {
        throw new DomainError("Booking not found", "NOT_FOUND");
    }

    return booking;
}

// Cancel a booking.
function cancelBooking(store, reference) {
    const booking = findBookingByReference(store, reference);

    if (
        booking.status === "cancelled" ||
        booking.status === "refunded" ||
        booking.status === "checked_in"
    ) {
        throw new DomainError(
            "Booking cannot be cancelled in its current state",
            "INVALID_STATE"
        );
    }

    const event = store.events.get(booking.eventId);
    const tier = event.tiers.get(booking.tierId);

    tier.sold -= booking.quantity;
    booking.status = "cancelled";

    return booking;
}

// Join the event waitlist.
function joinWaitlist(store, eventId, attendee) {
    const event = store.events.get(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    if (typeof attendee !== "string" || !attendee.trim()) {
        throw new DomainError("Attendee name is required", "VALIDATION");
    }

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

export {
    createStore,
    createEvent,
    addTier,
    publishEvent,
    unpublishEvent,
    listEventSummaries,
    bookTickets,
    cancelBooking,
    findBookingByReference,
    joinWaitlist
};