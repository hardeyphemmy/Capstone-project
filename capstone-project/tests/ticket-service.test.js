import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { InMemoryRepository } from "../src/data/in-memory-repository.js";
import { SQLiteRepository } from "../src/data/sqlite-repository.js";
import { BookingService } from "../src/services/booking-service.js";
import { EventService } from "../src/services/event-service.js";
import { TicketService } from "../src/services/ticket-service.js";

const BASE_NOW = Date.parse("2027-01-01T12:00:00.000Z");
const SECRET = "gatherly-ticket-test-secret-at-least-32-bytes";

const REPOSITORIES = [
  ["in-memory", () => new InMemoryRepository()],
  ["SQLite", (dbPath) => new SQLiteRepository({ dbPath })],
];

class TestClock {
  now() {
    return BASE_NOW;
  }
}

async function makePaidBooking(repository, suffix) {
  const attendee = repository.createUser({
    fullName: "Ticket Attendee",
    email: `ticket-attendee-${suffix}@example.com`,
    passwordHash: "test-password-hash",
    role: "attendee",
  });

  const organizer = repository.createUser({
    fullName: "Ticket Organizer",
    email: `ticket-organizer-${suffix}@example.com`,
    passwordHash: "test-password-hash",
    role: "organizer",
    organization: "Ticket Tests",
  });

  const staff = repository.createUser({
    fullName: "Ticket Staff",
    email: `ticket-staff-${suffix}@example.com`,
    passwordHash: "test-password-hash",
    role: "staff",
  });

  const eventService = new EventService(repository);

  const event = await eventService.create(
    {
      title: "Ticket Service Test",
      city: "Lagos",
      venue: "Test Hall",
      date: "2027-02-01T12:00:00.000Z",
    },
    organizer,
  );

  const tier = await eventService.addTier(
    event.id,
    {
      name: "General",
      priceKobo: 50000,
      capacity: 5,
    },
    organizer,
  );

  await eventService.publish(event.id, organizer);

  const bookingService = new BookingService(repository, {
    referenceGenerator: () => `ticket-${suffix}`,
    clock: new TestClock(),
    logger: { error() {} },
  });

  const booking = await bookingService.create(
    event.id,
    {
      tierId: tier.id,
      quantity: 2,
    },
    attendee,
  );

  await bookingService.pay(booking.reference, attendee);

  return { attendee, staff, event, tier, booking, bookingService };
}

for (const [repositoryName, createRepository] of REPOSITORIES) {
  test(`${repositoryName}: issues one ticket per paid booking quantity`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "gatherly-ticket-"));
    const repository = createRepository(join(directory, "test.sqlite"));

    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });

    const { attendee, booking } = await makePaidBooking(
      repository,
      `${repositoryName}-issue`,
    );

    const ticketService = new TicketService(repository, {
      signingSecret: SECRET,
      clock: new TestClock(),
    });

    const tickets = ticketService.issueForPaidBooking(booking);

    assert.equal(tickets.length, 2);
    assert.ok(tickets.every((ticket) => ticket.status === "valid"));
    assert.ok(tickets.every((ticket) => ticket.qrToken));
    assert.ok(tickets.every((ticket) => ticket.attendeeId === attendee.id));
  });

  test(`${repositoryName}: repeated issuance does not create duplicate tickets`, async (t) => {
    const directory = await mkdtemp(
      join(tmpdir(), "gatherly-ticket-idempotent-"),
    );
    const repository = createRepository(join(directory, "test.sqlite"));

    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });

    const { booking } = await makePaidBooking(
      repository,
      `${repositoryName}-idempotent`,
    );

    const ticketService = new TicketService(repository, {
      signingSecret: SECRET,
      clock: new TestClock(),
    });

    const first = ticketService.issueForPaidBooking(booking);
    const second = ticketService.issueForPaidBooking(booking);

    assert.equal(first.length, 2);
    assert.deepEqual(
      second.map((ticket) => ticket.id).sort(),
      first.map((ticket) => ticket.id).sort(),
    );

    assert.equal(repository.listTicketsByBooking(booking.reference).length, 2);
  });

  test(`${repositoryName}: staff can check in a ticket only once`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "gatherly-ticket-checkin-"));
    const repository = createRepository(join(directory, "test.sqlite"));

    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });

    const { booking, staff } = await makePaidBooking(
      repository,
      `${repositoryName}-checkin`,
    );

    const ticketService = new TicketService(repository, {
      signingSecret: SECRET,
      clock: new TestClock(),
    });

    const [ticket] = ticketService.issueForPaidBooking(booking);

    const checkedIn = ticketService.checkIn(ticket.qrToken, staff);

    assert.equal(checkedIn.status, "checked_in");
    assert.ok(checkedIn.checkedInAt);

    assert.throws(() => ticketService.checkIn(ticket.qrToken, staff), {
      code: "INVALID_STATE",
    });
  });

  test(`${repositoryName}: simultaneous scans allow only one check-in`, async (t) => {
    const directory = await mkdtemp(
      join(tmpdir(), "gatherly-ticket-concurrent-"),
    );
    const repository = createRepository(join(directory, "test.sqlite"));

    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });

    const { booking, staff } = await makePaidBooking(
      repository,
      `${repositoryName}-concurrent`,
    );

    const ticketService = new TicketService(repository, {
      signingSecret: SECRET,
      clock: new TestClock(),
    });

    const [ticket] = ticketService.issueForPaidBooking(booking);

    const results = await Promise.allSettled([
      Promise.resolve().then(() =>
        ticketService.checkIn(ticket.qrToken, staff),
      ),
      Promise.resolve().then(() =>
        ticketService.checkIn(ticket.qrToken, staff),
      ),
    ]);

    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1,
    );
    assert.equal(
      results.filter((result) => result.status === "rejected").length,
      1,
    );
    assert.equal(repository.getTicket(ticket.id).status, "checked_in");
  });
}

for (const [repositoryName, createRepository] of REPOSITORIES) {
  test(`${repositoryName}: refund revokes tickets and prevents check-in`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "gatherly-ticket-revoke-"));
    const repository = createRepository(join(directory, "test.sqlite"));

    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });

    const { staff, booking, bookingService } = await makePaidBooking(
      repository,
      `${repositoryName}-revoke`,
    );

    const ticketService = new TicketService(repository, {
      signingSecret: SECRET,
      clock: new TestClock(),
    });

    bookingService.ticketService = ticketService;

    const [ticket] = ticketService.issueForPaidBooking(booking);

    const refunded = await bookingService.cancel(booking.reference, {
      id: booking.attendeeId,
      role: "attendee",
    });

    assert.equal(refunded.status, "refunded");
    assert.equal(repository.getTicket(ticket.id).status, "revoked");

    assert.throws(() => ticketService.checkIn(ticket.qrToken, staff), {
      code: "INVALID_STATE",
    });
  });
}
