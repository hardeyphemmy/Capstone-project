import { randomUUID } from "node:crypto";
import { DomainError } from "../domain/errors.js";
import { createTicket, transitionTicket } from "../domain/ticket.js";
import {
  createTicketQrToken,
  verifyTicketQrToken,
} from "../security/ticket-signatures.js";
import { clockTime } from "../domain/booking-expiry.js";
import { requireRole } from "./authorization.js";

export class TicketService {
  constructor(
    repository,
    { signingSecret, clock = { now: () => Date.now() } } = {},
  ) {
    if (
      typeof signingSecret !== "string" ||
      Buffer.byteLength(signingSecret, "utf8") < 32
    ) {
      throw new DomainError(
        "VALIDATION",
        "A ticket signing secret of at least 32 bytes is required.",
      );
    }

    this.repository = repository;
    this.signingSecret = signingSecret;
    this.clock = clock;
  }

  issueForPaidBooking(booking) {
    if (!booking || booking.status !== "paid") {
      throw new DomainError(
        "INVALID_STATE",
        "Tickets can only be issued for paid bookings.",
      );
    }

    const existing = this.repository.listTicketsByBooking(booking.reference);
    if (existing.length > 0) {
      if (existing.length !== booking.quantity) {
        throw new DomainError(
          "INVALID_STATE",
          "The booking has an inconsistent number of tickets.",
        );
      }
      return existing.map((ticket) => this.#present(ticket));
    }

    const issuedAt = new Date(clockTime(this.clock)).toISOString();
    const tickets = [];

    for (let index = 0; index < booking.quantity; index += 1) {
      const ticket = createTicket({
        id: randomUUID(),
        bookingReference: booking.reference,
        attendeeId: booking.attendeeId,
        eventId: booking.eventId,
        tierId: booking.tierId,
        issuedAt,
      });

      this.repository.addTicket(ticket);
      tickets.push(this.#present(ticket));
    }

    return tickets;
  }

  listMine(user) {
    const attendee = requireRole(user, "attendee");
    return this.repository
      .listTicketsByAttendee(attendee.id)
      .map((ticket) => this.#present(ticket));
  }

  checkIn(token, user) {
    requireRole(user, "staff");

    const ticketId = verifyTicketQrToken(token, this.signingSecret);
    if (!ticketId) {
      throw new DomainError("INVALID_TICKET", "Ticket QR code is invalid.");
    }

    return this.repository.transaction(() => {
      const ticket = this.repository.getTicket(ticketId);
      if (!ticket) {
        throw new DomainError("INVALID_TICKET", "Ticket QR code is invalid.");
      }

      if (ticket.status !== "valid") {
        throw new DomainError(
          "INVALID_STATE",
          "Ticket has already been used or revoked.",
        );
      }

      const booking = this.repository.getBooking(ticket.bookingReference);
      if (!booking || booking.status !== "paid") {
        throw new DomainError(
          "INVALID_STATE",
          "Ticket is not valid for entry.",
        );
      }

      transitionTicket(
        ticket,
        "checked_in",
        new Date(clockTime(this.clock)).toISOString(),
      );
      this.repository.saveTicket(ticket);

      return this.#present(ticket);
    });
  }

  revokeForBooking(bookingReference) {
    const tickets = this.repository.listTicketsByBooking(bookingReference);

    for (const ticket of tickets) {
      if (ticket.status === "valid") {
        transitionTicket(ticket, "revoked");
        this.repository.saveTicket(ticket);
      }
    }

    return tickets;
  }

  #present(ticket) {
    return {
      ...ticket,
      qrToken:
        ticket.status === "valid"
          ? createTicketQrToken(ticket.id, this.signingSecret)
          : null,
    };
  }
}
