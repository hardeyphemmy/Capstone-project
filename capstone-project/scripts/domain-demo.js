import { createEvent, addTicketTier } from '../src/domain/event.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';
import { createBooking, cancelBooking } from '../src/domain/booking.js';
import { BookingReferenceLookup } from '../src/domain/booking-reference-lookup.js';
import { WaitlistQueue } from '../src/domain/waitlist-queue.js';

const event = createEvent({
  title: 'Community Tech Night',
  city: 'Lagos',
  venue: 'Innovation Hall',
  date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
});
const tier = createTicketTier({ name: 'General', priceKobo: 500000, capacity: 3 });
addTicketTier(event, tier);

const bookings = new BookingReferenceLookup();
const waitlist = new WaitlistQueue();

console.log(`Event: ${event.title} — ${event.city}`);
console.log(`Ticket tier: ${tier.name}; capacity: ${tier.capacity}`);

const firstBooking = createBooking({ event, tier, quantity: 2, referenceLookup: bookings });
const lastBooking = createBooking({ event, tier, quantity: 1, referenceLookup: bookings });
console.log(`Sold out: ${tier.sold}/${tier.capacity} tickets booked.`);
console.log(`Bookings created: ${firstBooking.reference}, ${lastBooking.reference}`);

try {
  createBooking({ event, tier, quantity: 1, referenceLookup: bookings });
} catch (error) {
  if (error.code !== 'SOLD_OUT') throw error;
  console.log(`Booking refused: ${error.message}`);
}

for (const attendee of ['Amara', 'Tunde', 'Zainab']) {
  waitlist.enqueue(attendee);
  console.log(`${attendee} joined the waitlist.`);
}

cancelBooking(lastBooking, tier);
console.log(`Booking ${lastBooking.reference} cancelled; ${tier.sold}/${tier.capacity} tickets remain booked.`);
console.log(`Next in the FIFO waitlist: ${waitlist.dequeue()}`);
