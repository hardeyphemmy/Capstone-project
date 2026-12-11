import { DomainError } from "./errors.js";

const TICKET_STATUSES = new Set(["valid", "checked_in", "revoked"]);

export function createTicket({
  id,
  bookingReference,
  attendeeId,
  eventId,
  tierId,
  issuedAt,
}) {
  const fields = {
    id,
    bookingReference,
    attendeeId,
    eventId,
    tierId,
    issuedAt,
  };

  for (const [name, value] of Object.entries(fields)) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new DomainError(
        "VALIDATION",
        `Ticket ${name} must be a non-empty string.`,
      );
    }
  }

  return {
    ...fields,
    status: "valid",
    checkedInAt: null,
  };
}

export function transitionTicket(ticket, nextStatus, checkedInAt = null) {
  if (!ticket || !TICKET_STATUSES.has(ticket.status)) {
    throw new DomainError("INVALID_STATE", "Ticket has an invalid state.");
  }

  if (nextStatus === "checked_in") {
    if (ticket.status !== "valid") {
      throw new DomainError(
        "INVALID_STATE",
        "Ticket cannot be checked in again.",
      );
    }

    if (typeof checkedInAt !== "string" || checkedInAt.trim() === "") {
      throw new DomainError("VALIDATION", "A check-in timestamp is required.");
    }

    ticket.status = "checked_in";
    ticket.checkedInAt = checkedInAt;
    return ticket;
  }

  if (nextStatus === "revoked") {
    if (ticket.status !== "valid") {
      throw new DomainError(
        "INVALID_STATE",
        "Only valid tickets can be revoked.",
      );
    }

    ticket.status = "revoked";
    return ticket;
  }

  throw new DomainError(
    "INVALID_STATE",
    "Unsupported ticket state transition.",
  );
}
