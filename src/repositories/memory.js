//In memory repository for events

export function createMemoryRepository() {
    const events = new Map();
    const tiers = new Map();
    const bookings = new Map();
    const bookingByReference = new Map();

    return{

        // save an event
        async createEvent(event) {
            events.set(event.id, event);
            return event;
        },

        // find event by Id
        async findEventById(eventId) {
            return events.get(eventId) || null;
        },

        //return all event
        async findAllEvent() {
            return Array.from(events.values());
        },

        //save a ticket tier
        async createTier(tier) {
            tiers.set(tier.id, tier);
            return tier;
        },

        //find a ticket tier by id
        async findTierById(tierId) {
            return tiers.get(tierId) || null;
        },

        //return all tier belongings to an event
        async findTiersByEventId(eventId) {
            return Array.from(tiers.values()).filter(
                tier => tier.eventId === eventId
            );
        },

        //save a booking
        async createBooking(booking) {
            bookings.set(booking.id, booking);
            bookingByReference.set(booking.reference, booking);
            return booking;
        },

        //find a booking by id
        async findBookingById(bookingId) {
            return bookings.get(bookingId) || null;
        },

        //find a booking by reference
        async findBookingByReference(reference) {
            return bookingByReference.get(reference) || null;
        },

        //return all booking
        async findAllBooking() {
            return Array.from(bookings.values());
        },

    };
}