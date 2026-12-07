import { BookingReferenceLookup } from '../domain/booking-reference-lookup.js';
import { DomainError } from '../domain/errors.js';
import { releaseTickets, reserveTickets } from '../domain/inventory.js';

export class InMemoryRepository {
  #events = new Map();
  #bookings = new BookingReferenceLookup();

  transaction(work) {
    return work();
  }

  addEvent(event) {
    if (this.#events.has(event.id)) {
      throw new DomainError('DUPLICATE_EVENT', 'Event IDs must be unique.');
    }
    this.#events.set(event.id, event);
    return event;
  }

  getEvent(eventId) {
    return this.#events.get(eventId);
  }

  listEvents() {
    return [...this.#events.values()];
  }

  saveEvent(event) {
    if (!this.#events.has(event.id)) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    this.#events.set(event.id, event);
    return event;
  }

  getBooking(reference) {
    return this.#bookings.get(reference);
  }

  getBookingReferenceLookup() {
    return this.#bookings;
  }

  saveBooking(booking) {
    if (this.#bookings.get(booking.reference) !== booking) {
      throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
    }
    return booking;
  }

  reserveInventory(_event, tier, quantity) {
    return reserveTickets(tier, quantity);
  }

  releaseInventory(_event, tier, quantity) {
    return releaseTickets(tier, quantity);
  }
}
