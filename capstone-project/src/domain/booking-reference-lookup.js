import { DomainError } from './errors.js';

export class BookingReferenceLookup {
  #bookings = new Map();

  add(booking) {
    const reference = booking?.reference;
    if (typeof reference !== 'string' || reference.trim() === '') {
      throw new DomainError('VALIDATION', 'A booking reference is required.');
    }
    if (this.#bookings.has(reference)) {
      throw new DomainError('DUPLICATE_REFERENCE', 'Booking references must be unique.');
    }
    this.#bookings.set(reference, booking);
    return booking;
  }

  get(reference) {
    return this.#bookings.get(reference);
  }

  values() {
    return [...this.#bookings.values()];
  }

  restore(values) {
    this.#bookings.clear();
    for (const booking of values) this.#bookings.set(booking.reference, booking);
  }

  has(reference) {
    return this.#bookings.has(reference);
  }

  size() {
    return this.#bookings.size;
  }
}
