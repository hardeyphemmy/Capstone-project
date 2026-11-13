// Import the inventory operations used in this demo.
import {
    createStore,
    createEvent,
    addTier,
    bookTickets,
    cancelBooking,
    joinWaitlist
} from './inventory.js';

// 1. Create a fresh in-memory store.
const store = createStore();

console.log('\n===== EVENT BOOKING DEMO =====\n');

// 2. Add an event to the store.
const event = createEvent(store, {
    title: 'JavaScript Developers Meetup',
    description: 'A practical JavaScript training event',
    city: 'Osogbo',
    date: '2027-01-15'
});

console.log(`Event created: ${event.title}`);

// 3. Add a ticket tier with capacity for one attendee.
const tier = addTier(store, event.id, {
    name: 'Regular',
    price: 5000,
    capacity: 1
});

console.log(`Ticket tier created: ${tier.name}`);
console.log(`Available tickets: ${tier.capacity - tier.booked}`);

// 4. David books the only available ticket.
const booking = bookTickets(
    store,
    event.id,
    tier.id,
    'David',
    1
);

console.log(`\nBooking confirmed for: ${booking.attendeeName}`);
console.log(`Booking reference: ${booking.reference}`);

// 5. Try booking another ticket to demonstrate the sold-out error.
console.log('\n--- Testing SOLD OUT ---');

try {
    bookTickets(store, event.id, tier.id, 'Blessing', 1);
} catch (error) {
    // Display the error code returned when no tickets are available.
    console.log(`Booking refused: ${error.code}`);
}

// 6. Add two attendees to the event's first-in, first-out waitlist.
console.log('\n--- Waitlist ---');

joinWaitlist(store, event.id, 'Blessing');
joinWaitlist(store, event.id, 'Samuel');

console.log('Blessing joined the waitlist.');
console.log('Samuel joined the waitlist.');

// 7. Cancel David's booking to release the ticket.
console.log('\n--- Cancellation ---');

cancelBooking(store, booking.reference);

console.log('David cancelled his booking.');
console.log(`Available tickets: ${tier.capacity - tier.booked}`);

// 8. Remove the next attendee from the waitlist and book the released ticket.
console.log('\n--- Waitlist Promotion ---');

const queue = store.waitlists.get(event.id);
const nextPerson = queue.dequeue();

if (nextPerson) {
    const newBooking = bookTickets(
        store,
        event.id,
        tier.id,
        nextPerson.attendeeName,
        1
    );

    console.log(`${nextPerson.attendeeName} receives the available ticket.`);
    console.log(`New booking reference: ${newBooking.reference}`);
}

// 9. Print the final ticket and waitlist counts.
console.log('\n===== FINAL RESULT =====');
console.log(`Tickets booked: ${tier.booked}`);
console.log(`People still waiting: ${queue.size()}`);