import { randomUUID } from 'node:crypto';
import { createBooking, MAX_TICKETS_PER_BOOKING } from '../domain/booking.js';
import { clockTime, createBookingExpiryTimestamps } from '../domain/booking-expiry.js';
import { DomainError } from '../domain/errors.js';
import { availableTickets } from '../domain/inventory.js';
import { requireRole } from './authorization.js';

export const WAITLIST_OFFER_DURATION_MS = 15 * 60 * 1000;

export class WaitlistService {
  constructor(repository, {
    clock = { now: () => Date.now() },
    referenceGenerator,
    logger = console,
  } = {}) {
    this.repository = repository;
    this.clock = clock;
    this.referenceGenerator = referenceGenerator;
    this.logger = logger;
  }

  async join(eventId, { tierId, quantity } = {}, user) {
    const attendee = requireRole(user, 'attendee');
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
      throw new DomainError('VALIDATION', `Waitlist quantity must be a whole number from 1 to ${MAX_TICKETS_PER_BOOKING}.`);
    }
    return this.repository.transaction(() => {
      const event = this.repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
      if (event.publicationStatus !== 'published') {
        throw new DomainError('INVALID_STATE', 'Only published events can be waitlisted.');
      }
      const tier = event.tiers.find((candidate) => candidate.id === tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found.');
      if (quantity > tier.capacity) {
        throw new DomainError('VALIDATION', 'Waitlist quantity cannot exceed the ticket tier capacity.');
      }

      const entry = this.repository.addWaitlistEntry({
        id: randomUUID(),
        eventId,
        tierId,
        attendeeId: attendee.id,
        quantity,
        position: this.repository.nextWaitlistPosition(eventId, tierId),
        queuedAt: new Date(clockTime(this.clock)).toISOString(),
        status: 'waiting',
      });
      this.offerAvailableTickets(event, tier);
      const offer = this.repository.listActiveWaitlistOffers(attendee.id, clockTime(this.clock))
        .find((candidate) => candidate.waitlistEntryId === entry.id);
      return { entry, ...(offer ? { offer } : {}) };
    });
  }

  async listActiveOffers(user) {
    const attendee = requireRole(user, 'attendee');
    return this.repository.listActiveWaitlistOffers(attendee.id, clockTime(this.clock));
  }

  async accept(offerId, user) {
    const attendee = requireRole(user, 'attendee');
    const result = this.repository.transaction(() => {
      const offer = this.repository.getWaitlistOffer(offerId);
      if (!offer) throw new DomainError('NOT_FOUND', 'Waitlist offer not found.');
      if (offer.attendeeId !== attendee.id) {
        throw new DomainError('FORBIDDEN', 'You are not allowed to accept this waitlist offer.');
      }
      if (offer.status !== 'active') {
        throw new DomainError('INVALID_STATE', 'This waitlist offer is no longer active.');
      }
      if (clockTime(this.clock) >= Date.parse(offer.expiresAt)) {
        return { expired: true };
      }

      const event = this.repository.getEvent(offer.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
      const tier = event.tiers.find((candidate) => candidate.id === offer.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found.');
      const booking = createBooking({
        event,
        tier,
        quantity: offer.quantity,
        attendeeId: attendee.id,
        ...createBookingExpiryTimestamps(this.clock),
        eventStartsAt: event.date,
        referenceLookup: this.repository.getBookingReferenceLookup(),
        referenceGenerator: this.referenceGenerator,
        inventoryAlreadyReserved: true,
      });
      offer.status = 'accepted';
      offer.acceptedAt = new Date(clockTime(this.clock)).toISOString();
      offer.bookingReference = booking.reference;
      this.repository.saveWaitlistOffer(offer);

      const entry = this.repository.getWaitlistEntry(offer.waitlistEntryId);
      if (!entry || entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'The waitlist entry for this offer is no longer active.');
      }
      entry.status = 'fulfilled';
      this.repository.saveWaitlistEntry(entry);
      return booking;
    });
    if (result?.expired) {
      throw new DomainError('INVALID_STATE', 'This waitlist offer has expired.');
    }
    return result;
  }

  async processExpiredOffers() {
    const now = clockTime(this.clock);
    const offerIds = this.repository.listExpiredWaitlistOffers(now).map(({ id }) => id);
    let expired = 0;
    for (const offerId of offerIds) {
      try {
        const changed = this.repository.transaction(() => {
          const offer = this.repository.getWaitlistOffer(offerId);
          if (!offer || offer.status !== 'active' || clockTime(this.clock) < Date.parse(offer.expiresAt)) {
            return false;
          }
          this.#expireOffer(offer);
          return true;
        });
        if (changed) expired += 1;
      } catch (error) {
        this.logger.error(`Waitlist offer expiry failed for ${offerId}; it remains eligible for retry.`, error);
      }
    }
    return expired;
  }

  offerAvailableTickets(event, tier) {
    let available = availableTickets(tier);
    if (available === 0) return 0;
    let offersCreated = 0;
    const waitingEntries = this.repository.listWaitlistEntries(event.id, tier.id, 'waiting');
    for (const entry of waitingEntries) {
      if (entry.quantity > available) continue;
      const offeredAt = new Date(clockTime(this.clock)).toISOString();
      const offer = {
        id: randomUUID(),
        waitlistEntryId: entry.id,
        attendeeId: entry.attendeeId,
        eventId: entry.eventId,
        tierId: entry.tierId,
        quantity: entry.quantity,
        offeredAt,
        expiresAt: new Date(Date.parse(offeredAt) + WAITLIST_OFFER_DURATION_MS).toISOString(),
        status: 'active',
      };
      this.repository.reserveInventory(event, tier, entry.quantity);
      this.repository.saveEvent(event);
      this.repository.addWaitlistOffer(offer);
      entry.status = 'offered';
      this.repository.saveWaitlistEntry(entry);
      available -= entry.quantity;
      offersCreated += 1;
    }
    return offersCreated;
  }

  #expireOffer(offer) {
    const event = this.repository.getEvent(offer.eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
    const tier = event.tiers.find((candidate) => candidate.id === offer.tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found.');
    const entry = this.repository.getWaitlistEntry(offer.waitlistEntryId);
    if (!entry || entry.status !== 'offered') {
      throw new DomainError('INVALID_STATE', 'The waitlist entry for this offer is no longer active.');
    }
    this.repository.releaseInventory(event, tier, offer.quantity);
    this.repository.saveEvent(event);
    offer.status = 'expired';
    this.repository.saveWaitlistOffer(offer);
    entry.status = 'expired';
    this.repository.saveWaitlistEntry(entry);
    this.offerAvailableTickets(event, tier);
  }
}
