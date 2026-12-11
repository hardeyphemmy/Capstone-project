import { DomainError } from "../domain/errors.js";
import { createBooking, cancelBooking } from "../domain/booking.js";
import { transitionBooking } from "../domain/booking-state-machine.js";
import {
  clockTime,
  createBookingExpiryTimestamps,
} from "../domain/booking-expiry.js";
import { calculateRefund } from "../domain/refund-policy.js";
import { requireOwnership, requireRole } from "./authorization.js";
import { WaitlistService } from "./waitlist-service.js";
import { TicketService } from "./ticket-service.js";

export class BookingService {
  constructor(
    repository,
    {
      referenceGenerator,
      clock = { now: () => Date.now() },
      logger = console,
      ticketService,
    } = {},
  ) {
    this.repository = repository;
    this.referenceGenerator = referenceGenerator;
    this.clock = clock;
    this.logger = logger;
    this.ticketService = ticketService;
    this.waitlistService = new WaitlistService(repository, {
      clock,
      referenceGenerator,
      logger,
    });
  }

  async create(eventId, { tierId, quantity } = {}, user) {
    const attendee = requireRole(user, "attendee");
    return this.repository.transaction(() => {
      const event = this.repository.getEvent(eventId);
      if (!event) throw new DomainError("NOT_FOUND", "Event not found.");
      if (event.publicationStatus !== "published") {
        throw new DomainError(
          "INVALID_STATE",
          "Tickets can only be booked for published events.",
        );
      }

      const tier = event.tiers.find((candidate) => candidate.id === tierId);
      if (!tier) throw new DomainError("NOT_FOUND", "Ticket tier not found.");

      const booking = createBooking({
        event,
        tier,
        quantity,
        attendeeId: attendee.id,
        ...createBookingExpiryTimestamps(this.clock),
        eventStartsAt: event.date,
        referenceLookup: this.repository.getBookingReferenceLookup(),
        referenceGenerator: this.referenceGenerator,
        reserveInventory: (targetEvent, targetTier, amount) =>
          this.repository.reserveInventory(targetEvent, targetTier, amount),
        releaseInventory: (targetEvent, targetTier, amount) =>
          this.repository.releaseInventory(targetEvent, targetTier, amount),
      });
      this.repository.saveEvent(event);
      return booking;
    });
  }

  async listByAttendee(user) {
    const attendee = requireRole(user, "attendee");
    return this.repository.listBookingsByAttendee(attendee.id);
  }

  async get(reference, user) {
    const attendee = requireRole(user, "attendee");
    const booking = this.repository.getBooking(reference);
    if (!booking)
      throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
    requireOwnership(attendee, booking.attendeeId);
    return booking;
  }

  async previewRefund(reference, user) {
    const attendee = requireRole(user, "attendee");
    return this.repository.transaction(() => {
      const booking = this.repository.getBooking(reference);
      if (!booking)
        throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
      requireOwnership(attendee, booking.attendeeId);
      if (booking.status !== "pending" && booking.status !== "paid") {
        throw new DomainError(
          "INVALID_STATE",
          "Only pending or paid bookings can be previewed for cancellation.",
        );
      }
      if (this.#isExpired(booking)) {
        throw new DomainError(
          "INVALID_STATE",
          "An expired booking cannot be previewed for cancellation.",
        );
      }

      const event = this.repository.getEvent(booking.eventId);
      if (!event) throw new DomainError("NOT_FOUND", "Event not found.");
      const refund =
        booking.status === "paid"
          ? calculateRefund(
              booking.totalPriceKobo,
              booking.eventStartsAt ?? event.date,
              clockTime(this.clock),
            )
          : { refundAmountKobo: 0, refundPercent: 0 };
      return {
        reference: booking.reference,
        status: booking.status,
        totalPriceKobo: booking.totalPriceKobo,
        refundAmountKobo: refund.refundAmountKobo,
        refundPercent: refund.refundPercent,
      };
    });
  }

  async pay(reference, user) {
    const attendee = requireRole(user, "attendee");

    const result = this.repository.transaction(() => {
      const booking = this.repository.getBooking(reference);

      if (!booking) {
        throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
      }

      requireOwnership(attendee, booking.attendeeId);

      if (this.#isExpired(booking)) {
        this.#expirePendingBooking(booking);
        return { expired: true };
      }

      // Make repeated payment requests safe.
      if (booking.status === "paid") {
        const tickets = this.ticketService
          ? this.ticketService.issueForPaidBooking(booking)
          : [];
        return { booking, tickets };
      }

      transitionBooking(booking, "paid");
      const savedBooking = this.repository.saveBooking(booking);

      // Ticket creation shares the payment transaction.
      const tickets = this.ticketService
        ? this.ticketService.issueForPaidBooking(savedBooking)
        : [];

      return { booking: savedBooking, tickets };
    });

    if (result?.expired) {
      throw new DomainError(
        "CHECKOUT_EXPIRED",
        "This booking has expired. Choose tickets again to start a new checkout.",
      );
    }

    // Preserve the existing booking response shape.
    return result.booking ?? result;
  }

  async cancel(reference, user) {
    const attendee = requireRole(user, "attendee");
    const result = this.repository.transaction(() => {
      const booking = this.repository.getBooking(reference);
      if (!booking)
        throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
      requireOwnership(attendee, booking.attendeeId);
      if (this.#isExpired(booking)) {
        this.#expirePendingBooking(booking);
        return { expired: true };
      }
      const event = this.repository.getEvent(booking.eventId);
      if (!event) throw new DomainError("NOT_FOUND", "Event not found.");
      const tier = event.tiers.find(
        (candidate) => candidate.id === booking.tierId,
      );
      if (!tier) throw new DomainError("NOT_FOUND", "Ticket tier not found.");

      let refundRecord;
      if (booking.status === "paid") {
        this.ticketService?.revokeForBooking(booking.reference);

        const refundedAt = new Date(clockTime(this.clock)).toISOString();

        const refund = calculateRefund(
          booking.totalPriceKobo,
          booking.eventStartsAt ?? event.date,
          Date.parse(refundedAt),
        );
        refundRecord = { ...refund, refundedAt };
      }
      cancelBooking(
        booking,
        tier,
        this.repository.getBookingReferenceLookup(),
        refundRecord,
      );
      this.repository.saveEvent(event);
      const savedBooking = this.repository.saveBooking(booking);
      this.waitlistService.offerAvailableTickets(event, tier);
      return savedBooking;
    });
    if (result?.expired) {
      throw new DomainError(
        "INVALID_STATE",
        "An expired booking cannot be cancelled.",
      );
    }
    return result;
  }

  async expireDueBookings() {
    const now = clockTime(this.clock);
    const references = this.repository
      .listExpiredPendingBookings(now)
      .map(({ reference }) => reference);
    let expired = 0;
    for (const reference of references) {
      try {
        const changed = this.repository.transaction(() => {
          const booking = this.repository.getBooking(reference);
          if (!booking || !this.#isExpired(booking)) return false;
          this.#expirePendingBooking(booking);
          return true;
        });
        if (changed) expired += 1;
      } catch (error) {
        this.logger.error(
          `Booking expiry failed for ${reference}; it remains eligible for retry.`,
          error,
        );
      }
    }
    return expired;
  }

  #isExpired(booking) {
    return (
      booking.status === "pending" &&
      booking.expiresAt != null &&
      clockTime(this.clock) >= Date.parse(booking.expiresAt)
    );
  }

  #expirePendingBooking(booking) {
    if (
      booking.status !== "pending" ||
      booking.expiresAt == null ||
      clockTime(this.clock) < Date.parse(booking.expiresAt)
    )
      return false;
    const event = this.repository.getEvent(booking.eventId);
    if (!event) throw new DomainError("NOT_FOUND", "Event not found.");
    const tier = event.tiers.find(
      (candidate) => candidate.id === booking.tierId,
    );
    if (!tier) throw new DomainError("NOT_FOUND", "Ticket tier not found.");
    this.repository.releaseInventory(event, tier, booking.quantity);
    transitionBooking(booking, "expired");
    this.repository.saveEvent(event);
    this.repository.saveBooking(booking);
    this.waitlistService.offerAvailableTickets(event, tier);
    return true;
  }
}
