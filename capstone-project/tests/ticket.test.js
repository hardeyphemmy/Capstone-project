import assert from "node:assert/strict";
import { test } from "node:test";
import { createTicket, transitionTicket } from "../src/domain/ticket.js";

const validTicket = () =>
  createTicket({
    id: "ticket-123",
    bookingReference: "BK-123",
    attendeeId: "attendee-1",
    eventId: "event-1",
    tierId: "tier-1",
    issuedAt: "2026-12-11T10:00:00.000Z",
  });

test("creates a valid ticket with the required fields", () => {
  const ticket = validTicket();

  assert.equal(ticket.status, "valid");
  assert.equal(ticket.checkedInAt, null);
  assert.equal(ticket.bookingReference, "BK-123");
});

test("rejects missing or empty ticket fields", () => {
  for (const field of [
    "id",
    "bookingReference",
    "attendeeId",
    "eventId",
    "tierId",
    "issuedAt",
  ]) {
    const data = {
      id: "ticket-123",
      bookingReference: "BK-123",
      attendeeId: "attendee-1",
      eventId: "event-1",
      tierId: "tier-1",
      issuedAt: "2026-12-11T10:00:00.000Z",
    };

    data[field] = "";

    assert.throws(() => createTicket(data), {
      code: "VALIDATION",
    });
  }
});

test("allows a valid ticket to be checked in once", () => {
  const ticket = validTicket();
  const timestamp = "2026-12-11T11:00:00.000Z";

  assert.strictEqual(transitionTicket(ticket, "checked_in", timestamp), ticket);

  assert.equal(ticket.status, "checked_in");
  assert.equal(ticket.checkedInAt, timestamp);
});

test("rejects repeated check-in without changing the ticket", () => {
  const ticket = validTicket();

  transitionTicket(ticket, "checked_in", "2026-12-11T11:00:00.000Z");

  const before = structuredClone(ticket);

  assert.throws(
    () => transitionTicket(ticket, "checked_in", "2026-12-11T12:00:00.000Z"),
    { code: "INVALID_STATE" },
  );

  assert.deepEqual(ticket, before);
});

test("allows a valid ticket to be revoked", () => {
  const ticket = validTicket();

  transitionTicket(ticket, "revoked");

  assert.equal(ticket.status, "revoked");
  assert.equal(ticket.checkedInAt, null);
});

test("rejects check-in of revoked tickets", () => {
  const ticket = validTicket();
  transitionTicket(ticket, "revoked");

  assert.throws(
    () => transitionTicket(ticket, "checked_in", "2026-12-11T11:00:00.000Z"),
    { code: "INVALID_STATE" },
  );
});

test("rejects unsupported transitions and invalid timestamps", () => {
  const ticket = validTicket();

  assert.throws(() => transitionTicket(ticket, "checked_in"), {
    code: "VALIDATION",
  });

  assert.throws(() => transitionTicket(ticket, "unknown"), {
    code: "INVALID_STATE",
  });

  assert.equal(ticket.status, "valid");
});
