import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { InMemoryRepository } from "../src/data/in-memory-repository.js";
import { createApiRouter } from "../src/http/router.js";
import { createApp } from "../src/server/app.js";
import { EventService } from "../src/services/event-service.js";
import { SessionService } from "../src/services/session-service.js";

const SECRET = "gatherly-ticket-api-test-secret-at-least-32-bytes";

test("ticket API enforces ownership, staff authorization, CSRF, and one-time QR check-in", async (t) => {
  const repository = new InMemoryRepository();

  const createUser = (name, role = "attendee") =>
    repository.createUser({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(" ", "-")}-${randomUUID()}@example.com`,
      passwordHash: "test-password-hash",
      role,
      ...(role === "organizer" ? { organization: "Test Events" } : {}),
    });

  const attendee = createUser("Ticket Attendee");
  const otherAttendee = createUser("Other Attendee");
  const organizer = createUser("Ticket Organizer", "organizer");
  const staff = createUser("Ticket Staff", "staff");

  const sessions = new SessionService(repository);
  const identities = {
    attendee: sessions.createSession(attendee.id),
    other: sessions.createSession(otherAttendee.id),
    organizer: sessions.createSession(organizer.id),
    staff: sessions.createSession(staff.id),
  };

  const eventService = new EventService(repository);
  const event = await eventService.create(
    {
      title: "Ticket API Test",
      city: "Lagos",
      venue: "Test Hall",
      date: "2027-02-01T12:00:00.000Z",
    },
    organizer,
  );

  const tier = await eventService.addTier(
    event.id,
    { name: "General", priceKobo: 1500, capacity: 5 },
    organizer,
  );
  await eventService.publish(event.id, organizer);

  const server = createServer(
    createApp({
      apiRouter: createApiRouter({
        repository,
        ticketSigningSecret: SECRET,
        referenceGenerator: () => "TICKET-API-BOOKING",
      }),
    }),
  );

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(() => {
    repository.close?.();
    return new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cookie = (identity) => `event_ticketing_session=${identity.sessionId}`;

  const post = (path, identity, body, csrf = identity?.csrfToken) =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(identity ? { Cookie: cookie(identity) } : {}),
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: JSON.stringify(body),
    });

  // Create a booking through the existing API.
  const bookingResponse = await post(
    `/api/events/${event.id}/bookings`,
    identities.attendee,
    { tierId: tier.id, quantity: 2 },
  );

  assert.equal(bookingResponse.status, 201);
  const booking = (await bookingResponse.json()).data;

  // Payment must issue one ticket per booking quantity.
  const paymentResponse = await post(
    `/api/bookings/${booking.reference}/pay`,
    identities.attendee,
    {},
  );

  assert.equal(paymentResponse.status, 200);

  const issuedTickets = repository.listTicketsByBooking(booking.reference);
  assert.equal(issuedTickets.length, 2);
  assert.ok(issuedTickets.every((ticket) => ticket.status === "valid"));

  // Unauthenticated users cannot list tickets.
  assert.equal((await fetch(`${baseUrl}/api/tickets/mine`)).status, 401);

  // Organizers cannot access the attendee ticket list.
  assert.equal(
    (
      await fetch(`${baseUrl}/api/tickets/mine`, {
        headers: { Cookie: cookie(identities.organizer) },
      })
    ).status,
    403,
  );

  // Attendees only see their own tickets.
  const mineResponse = await fetch(`${baseUrl}/api/tickets/mine`, {
    headers: { Cookie: cookie(identities.attendee) },
  });

  assert.equal(mineResponse.status, 200);
  const mine = (await mineResponse.json()).data;
  assert.equal(mine.length, 2);
  assert.ok(
    mine.every((ticket) => ticket.bookingReference === booking.reference),
  );
  assert.ok(mine.every((ticket) => ticket.qrToken));

  const otherResponse = await fetch(`${baseUrl}/api/tickets/mine`, {
    headers: { Cookie: cookie(identities.other) },
  });

  assert.equal(otherResponse.status, 200);
  assert.deepEqual((await otherResponse.json()).data, []);

  const [ticket] = mine;

  // Only staff can check in tickets.
  assert.equal(
    (
      await post("/api/tickets/check-in", identities.attendee, {
        qrToken: ticket.qrToken,
      })
    ).status,
    403,
  );

  // Check-in requires CSRF protection.
  assert.equal(
    (
      await post(
        "/api/tickets/check-in",
        identities.staff,
        { qrToken: ticket.qrToken },
        null,
      )
    ).status,
    403,
  );

  // Forged QR tokens are rejected.
  const forgedResponse = await post("/api/tickets/check-in", identities.staff, {
    qrToken: `${randomUUID()}.forged-signature`,
  });

  assert.equal(forgedResponse.status, 400);
  assert.equal((await forgedResponse.json()).error.code, "INVALID_TICKET");

  // A valid ticket can be checked in once.
  const checkInResponse = await post(
    "/api/tickets/check-in",
    identities.staff,
    { qrToken: ticket.qrToken },
  );

  assert.equal(checkInResponse.status, 200);
  const checkedIn = (await checkInResponse.json()).data;
  assert.equal(checkedIn.status, "checked_in");
  assert.equal(checkedIn.id, ticket.id);
  assert.equal("qrToken" in checkedIn, false);

  // Repeated scans are rejected.
  const repeatedResponse = await post(
    "/api/tickets/check-in",
    identities.staff,
    { qrToken: ticket.qrToken },
  );

  assert.equal(repeatedResponse.status, 409);
  assert.equal((await repeatedResponse.json()).error.code, "INVALID_STATE");
});
