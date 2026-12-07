import { DomainError } from '../domain/errors.js';
import { createBooking, cancelBooking } from '../domain/booking.js';
import { transitionBooking } from '../domain/booking-state-machine.js';
import { requireOwnership, requireRole } from './authorization.js';

export class BookingService {
  constructor(repository, { referenceGenerator } = {}) {
    this.repository = repository;
    this.referenceGenerator = referenceGenerator;
  }

  async create(eventId, { tierId, quantity } = {}, user) {
    const attendee = requireRole(user, 'attendee');
    return this.repository.transaction(() => {
      const event = this.repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
      if (event.publicationStatus !== 'published') {
        throw new DomainError('INVALID_STATE', 'Tickets can only be booked for published events.');
      }

      const tier = event.tiers.find((candidate) => candidate.id === tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found.');

      const booking = createBooking({
        event,
        tier,
        quantity,
        attendeeId: attendee.id,
        referenceLookup: this.repository.getBookingReferenceLookup(),
        referenceGenerator: this.referenceGenerator,
        reserveInventory: (targetEvent, targetTier, amount) => (
          this.repository.reserveInventory(targetEvent, targetTier, amount)
        ),
        releaseInventory: (targetEvent, targetTier, amount) => (
          this.repository.releaseInventory(targetEvent, targetTier, amount)
        ),
      });
      this.repository.saveEvent(event);
      return booking;
    });
  }

  async listByAttendee(user) {
    const attendee = requireRole(user, 'attendee');
    return this.repository.listBookingsByAttendee(attendee.id);
  }

  async get(reference, user) {
    const attendee = requireRole(user, 'attendee');
    const booking = this.repository.getBooking(reference);
    if (!booking) throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
    requireOwnership(attendee, booking.attendeeId);
    return booking;
  }

  async pay(reference, user) {
    const attendee = requireRole(user, 'attendee');
    return this.repository.transaction(() => {
      const booking = this.repository.getBooking(reference);
      if (!booking) throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
      requireOwnership(attendee, booking.attendeeId);

      transitionBooking(booking, 'paid');
      return this.repository.saveBooking(booking);
    });
  }

  async cancel(reference, user) {
    const attendee = requireRole(user, 'attendee');
    return this.repository.transaction(() => {
      const booking = this.repository.getBooking(reference);
      if (!booking) throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
      requireOwnership(attendee, booking.attendeeId);
      const event = this.repository.getEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
      const tier = event.tiers.find((candidate) => candidate.id === booking.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found.');

      cancelBooking(booking, tier, this.repository.getBookingReferenceLookup());
      this.repository.saveEvent(event);
      return this.repository.saveBooking(booking);
    });
  }
}
