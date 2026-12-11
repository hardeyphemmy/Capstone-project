import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { InMemoryRepository } from "../src/data/in-memory-repository.js";
import { createApiRouter } from "../src/http/router.js";
import { createApp } from "../src/server/app.js";
import { BookingService } from "../src/services/booking-service.js";
import { EventService } from "../src/services/event-service.js";

test("frontend waitlist client joins, lists, accepts and pays through the authenticated API", async (t) => {
  const directory = await mkdtemp(
    join(tmpdir(), "gatherly-frontend-waitlist-"),
  );
  const repository = new InMemoryRepository();
  const organizer = repository.createUser({
    fullName: "Frontend Waitlist Organizer",
    email: "frontend-wl-organizer@example.com",
    passwordHash: "test-password-hash",
    role: "organizer",
    organization: "Gatherly Tests",
  });
  const holder = repository.createUser({
    fullName: "Ticket Holder",
    email: "frontend-wl-holder@example.com",
    passwordHash: "test-password-hash",
    role: "attendee",
  });
  const eventService = new EventService(repository);
  const event = await eventService.create(
    {
      title: "Frontend Waitlist Event",
      city: "Lagos",
      venue: "Test Hall",
      date: "2027-02-01T12:00:00.000Z",
    },
    organizer,
  );
  const tier = await eventService.addTier(
    event.id,
    { name: "General", priceKobo: 2500, capacity: 1 },
    organizer,
  );
  await eventService.publish(event.id, organizer);
  let reference = 0;
  const bookingService = new BookingService(repository, {
    referenceGenerator: () => `FRONTEND-WL-${++reference}`,
  });
  const held = await bookingService.create(
    event.id,
    { tierId: tier.id, quantity: 1 },
    holder,
  );
  let routeApiRequest;

  const server = createServer(
    createApp({
      apiRouter: (req, res) => routeApiRequest(req, res),
    }),
  );
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    repository.close?.();
    await rm(directory, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  routeApiRequest = createApiRouter({
    repository,
    applicationOrigin: baseUrl,
    referenceGenerator: () => `FRONTEND-WL-ACCEPT-${++reference}`,
  });
  let cookie = "";
  globalThis.fetch = async (path, options = {}) => {
    const response = await originalFetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        ...options.headers,
        Origin: baseUrl,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";", 1)[0];
    return response;
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const api = await import(`../js/api.js?frontend-waitlist=${Date.now()}`);
  const user = await api.register({
    fullName: "Waitlist Attendee",
    email: "frontend-wl-attendee@example.com",
    password: "Waitlist Pass 8!",
    role: "attendee",
  });
  assert.equal(user.role, "attendee");

  const liveEvent = await api.getEvent(event.id);
  assert.equal(liveEvent.backend, true);
  assert.ok(
    (await api.listEvents()).some((candidate) => candidate.id === event.id),
  );
  const joined = await api.joinWaitlist({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1,
  });
  assert.equal(joined.entry.status, "waiting");
  await bookingService.cancel(held.reference, holder);

  const [offer] = await api.listWaitlistOffers();
  assert.equal(offer.eventTitle, event.title);
  assert.equal(offer.tierName, tier.name);
  assert.equal(offer.quantity, 1);
  const pending = await api.acceptWaitlistOffer(offer);
  assert.equal(pending.backend, true);
  assert.equal(pending.status, "pending");
  assert.equal(pending.lines[0].name, tier.name);
  assert.ok(Number.isFinite(pending.expiresAt));

  const paid = await api.payBooking(pending.reference, {
    cardNumber: "mock-checkout-does-not-send-card",
  });
  assert.equal(paid.status, "paid");
  assert.equal(
    (await bookingService.get(pending.reference, user)).status,
    "paid",
  );
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
});
