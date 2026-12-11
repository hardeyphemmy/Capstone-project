import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { test } from "node:test";
import { createApp } from "../src/server/app.js";
import { createApiRouter } from "../src/http/router.js";
import { InMemoryRepository } from "../src/data/in-memory-repository.js";
import { SessionService } from "../src/services/session-service.js";
import { transitionBooking } from "../src/domain/booking-state-machine.js";

const apiSessions = new Map();

async function withApiServer(
  run,
  repository = new InMemoryRepository(),
  { referenceGenerator, clock } = {},
) {
  const sessionService = new SessionService(repository);
  const organizer = repository.createUser({
    fullName: "Test Organizer",
    email: `organizer-${randomUUID()}@example.com`,
    passwordHash: "test-password-hash",
    role: "organizer",
    organization: "Test Events",
  });
  const attendee = repository.createUser({
    fullName: "Test Attendee",
    email: `attendee-${randomUUID()}@example.com`,
    passwordHash: "test-password-hash",
    role: "attendee",
  });
  const server = createServer(
    createApp({
      apiRouter: createApiRouter({ repository, referenceGenerator, clock }),
    }),
  );
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    apiSessions.set(baseUrl, {
      organizer: sessionService.createSession(organizer.id),
      attendee: sessionService.createSession(attendee.id),
    });
    return await run(baseUrl, repository);
  } finally {
    apiSessions.delete(`http://127.0.0.1:${server.address().port}`);
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function roleForPath(path) {
  const pathname = new URL(path, "http://localhost").pathname;
  if (/^\/api\/events\/[^/]+\/bookings$/.test(pathname)) return "attendee";
  if (pathname.startsWith("/api/bookings/")) return "attendee";
  return "organizer";
}

function apiFetch(baseUrl, path, options = {}) {
  const headers = { ...options.headers };
  const session = apiSessions.get(baseUrl)?.[roleForPath(path)];
  if (!Object.keys(headers).some((name) => name.toLowerCase() === "cookie")) {
    if (session)
      headers.Cookie = `event_ticketing_session=${session.sessionId}`;
  }
  const method = (options.method ?? "GET").toUpperCase();
  if (
    session &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
    !Object.keys(headers).some((name) => name.toLowerCase() === "x-csrf-token")
  ) {
    headers["X-CSRF-Token"] = session.csrfToken;
  }
  return fetch(`${baseUrl}${path}`, { ...options, headers });
}

function postJson(baseUrl, path, body) {
  return apiFetch(baseUrl, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
function sendChunkedRequest(baseUrl, path, chunks, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);

    const request = httpRequest(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Transfer-Encoding": "chunked",
          ...headers,
        },
      },
      resolve,
    );

    request.on("error", reject);

    for (const chunk of chunks) {
      request.write(chunk);
    }

    request.end();
  });
}

async function createPublishedEvent(
  baseUrl,
  {
    title = "Lagos Jazz Night",
    city = "Lagos",
    date = "2027-01-15T18:00:00.000Z",
    tier = { name: "General", priceKobo: 1000, capacity: 4 },
  } = {},
) {
  const eventResponse = await postJson(baseUrl, "/api/events", {
    title,
    city,
    venue: "Community Hall",
    date,
  });
  assert.equal(eventResponse.status, 201);
  const event = (await eventResponse.json()).data;

  let createdTier;
  if (tier) {
    const tierResponse = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      tier,
    );
    assert.equal(tierResponse.status, 201);
    createdTier = (await tierResponse.json()).data;
  }
  const publishResponse = await postJson(
    baseUrl,
    `/api/events/${event.id}/publish`,
  );
  assert.equal(publishResponse.status, 200);
  return {
    event,
    tier: createdTier,
    published: (await publishResponse.json()).data,
  };
}

test("POST /api/events creates a draft event and validation errors use the common JSON shape", async () => {
  await withApiServer(async (baseUrl) => {
    const response = await postJson(baseUrl, "/api/events", {
      title: "Community Night",
      city: "Lagos",
      venue: "Town Hall",
      date: "2027-02-28",
    });
    assert.equal(response.status, 201);
    assert.match(
      response.headers.get("content-type"),
      /^application\/json(?:;|$)/,
    );
    const body = await response.json();
    assert.equal(body.data.title, "Community Night");
    assert.equal(body.data.publicationStatus, "draft");
    assert.deepEqual(body.data.tiers, []);

    const invalid = await postJson(baseUrl, "/api/events", {
      title: "",
      city: "Lagos",
      venue: "Town Hall",
      date: "2027-02-31",
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), {
      error: { code: "VALIDATION", message: "Event title is required." },
    });
  });
});

test("ticket tiers can be created and events may be published without tiers", async () => {
  await withApiServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl);
    assert.equal(tier.priceKobo, 1000);
    assert.equal(tier.capacity, 4);
    assert.equal(tier.sold, 0);
    assert.equal(event.publicationStatus, "draft");

    const emptyTierEvent = await createPublishedEvent(baseUrl, {
      title: "No Tier Event",
      tier: null,
    });
    assert.equal(emptyTierEvent.published.publicationStatus, "published");
    assert.deepEqual(emptyTierEvent.published.tiers, []);

    const duplicatePublish = await postJson(
      baseUrl,
      `/api/events/${emptyTierEvent.event.id}/publish`,
    );
    assert.equal(duplicatePublish.status, 409);
    assert.equal((await duplicatePublish.json()).error.code, "INVALID_STATE");
  });
});

test("invalid tiers, unsupported methods and unknown API routes return consistent errors", async () => {
  await withApiServer(async (baseUrl) => {
    const eventResponse = await postJson(baseUrl, "/api/events", {
      title: "Events",
      city: "Lagos",
      venue: "Hall",
      date: "2027-01-15",
    });
    const { data: event } = await eventResponse.json();

    const invalidTier = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      {
        name: "Invalid",
        priceKobo: 10.5,
        capacity: 4,
      },
    );
    assert.equal(invalidTier.status, 400);
    assert.equal((await invalidTier.json()).error.code, "VALIDATION");

    const method = await apiFetch(baseUrl, "/api/events", { method: "DELETE" });
    assert.equal(method.status, 405);
    assert.equal(method.headers.get("allow"), "GET, HEAD, POST");
    assert.deepEqual(await method.json(), {
      error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." },
    });

    const unknown = await apiFetch(baseUrl, "/api/not-a-route");
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), {
      error: { code: "NOT_FOUND", message: "API route not found." },
    });
  });
});

test("GET /api/events searches, filters and sorts published events only", async () => {
  await withApiServer(async (baseUrl) => {
    const cheapest = await createPublishedEvent(baseUrl, {
      title: "Lagos Jazz Night",
      city: "Lagos",
      date: "2027-01-15T12:00:00.000Z",
      tier: { name: "General", priceKobo: 500, capacity: 3 },
    });
    await createPublishedEvent(baseUrl, {
      title: "Abuja Jazz Evening",
      city: "Abuja",
      date: "2027-01-16T12:00:00.000Z",
      tier: { name: "General", priceKobo: 900, capacity: 2 },
    });
    const draftResponse = await postJson(baseUrl, "/api/events", {
      title: "Hidden Lagos Jazz",
      city: "Lagos",
      venue: "Private Hall",
      date: "2027-01-15",
    });
    const draft = (await draftResponse.json()).data;

    const filtered = await fetch(
      `${baseUrl}/api/events?q=JAZZ&city=lagos&from=2027-01-15&to=2027-01-16&minPriceKobo=400&maxPriceKobo=600`,
    );
    assert.equal(filtered.status, 200);
    assert.deepEqual(
      (await filtered.json()).data.map((event) => event.id),
      [cheapest.event.id],
    );

    const sorted = await apiFetch(baseUrl, "/api/events?sort=price-desc");
    const sortedEvents = (await sorted.json()).data;
    assert.equal(sorted.status, 200);
    assert.equal(sortedEvents.length, 2);
    assert.notEqual(sortedEvents[0].id, draft.id);

    const invalidPrice = await apiFetch(
      baseUrl,
      "/api/events?minPriceKobo=1.5",
    );
    assert.equal(invalidPrice.status, 400);
    assert.equal((await invalidPrice.json()).error.code, "VALIDATION");
  });
});

test("missing event, tier and booking resources return JSON 404 responses", async () => {
  await withApiServer(async (baseUrl) => {
    const missingRequests = [
      postJson(baseUrl, "/api/events/missing/tiers", {
        name: "General",
        priceKobo: 100,
        capacity: 2,
      }),
      postJson(baseUrl, "/api/events/missing/publish"),
      postJson(baseUrl, "/api/events/missing/bookings", {
        tierId: "missing",
        quantity: 1,
      }),
      postJson(baseUrl, "/api/bookings/missing/pay"),
      apiFetch(baseUrl, "/api/bookings/missing", { method: "DELETE" }),
    ];

    for (const response of await Promise.all(missingRequests)) {
      assert.equal(response.status, 404);
      assert.match(
        response.headers.get("content-type"),
        /^application\/json(?:;|$)/,
      );
      assert.ok((await response.json()).error);
    }
  });
});

test("booking, mock payment, pending cancellation and paid refund preserve lifecycle state", async () => {
  await withApiServer(async (baseUrl, repository) => {
    const { event, tier } = await createPublishedEvent(baseUrl, {
      tier: { name: "General", priceKobo: 1250, capacity: 4 },
    });
    const bookingResponse = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 2,
      },
    );
    assert.equal(bookingResponse.status, 201);
    const booking = (await bookingResponse.json()).data;
    assert.equal(booking.status, "pending");
    assert.equal(booking.totalPriceKobo, 2500);
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 2);

    const paymentResponse = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
    );
    assert.equal(paymentResponse.status, 200);
    assert.equal((await paymentResponse.json()).data.status, "paid");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 2);

    const paidCancel = await apiFetch(
      baseUrl,
      `/api/bookings/${booking.reference}`,
      {
        method: "DELETE",
      },
    );
    assert.equal(paidCancel.status, 200);
    const refundedBooking = (await paidCancel.json()).data;
    assert.equal(refundedBooking.status, "refunded");
    assert.ok(Number.isSafeInteger(refundedBooking.refundAmountKobo));
    assert.equal(refundedBooking.totalPriceKobo, 2500);
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);

    const pendingResponse = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 2,
      },
    );
    const pendingBooking = (await pendingResponse.json()).data;
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 2);
    const cancelResponse = await apiFetch(
      baseUrl,
      `/api/bookings/${pendingBooking.reference}`,
      {
        method: "DELETE",
      },
    );
    assert.equal(cancelResponse.status, 200);
    assert.equal((await cancelResponse.json()).data.status, "cancelled");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);

    const repeatedCancel = await apiFetch(
      baseUrl,
      `/api/bookings/${pendingBooking.reference}`,
      {
        method: "DELETE",
      },
    );
    assert.equal(repeatedCancel.status, 409);
    assert.equal((await repeatedCancel.json()).error.code, "INVALID_STATE");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);

    const payCancelled = await postJson(
      baseUrl,
      `/api/bookings/${pendingBooking.reference}/pay`,
    );
    assert.equal(payCancelled.status, 409);
    assert.equal((await payCancelled.json()).error.code, "INVALID_STATE");
  });
});

test("refund preview is authenticated, and DELETE records the same paid-booking refund once", async () => {
  let now = Date.parse("2027-01-01T12:00:00.000Z");
  const clock = { now: () => now };
  await withApiServer(
    async (baseUrl, repository) => {
      const eventDate = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { event, tier } = await createPublishedEvent(baseUrl, {
        date: eventDate,
        tier: { name: "General", priceKobo: 101, capacity: 2 },
      });
      const created = await postJson(
        baseUrl,
        `/api/events/${event.id}/bookings`,
        {
          tierId: tier.id,
          quantity: 1,
        },
      );
      const booking = (await created.json()).data;
      assert.equal(
        (await postJson(baseUrl, `/api/bookings/${booking.reference}/pay`))
          .status,
        200,
      );

      const previewResponse = await apiFetch(
        baseUrl,
        `/api/bookings/${booking.reference}/refund-preview`,
      );
      assert.equal(previewResponse.status, 200);
      const preview = (await previewResponse.json()).data;
      assert.equal(preview.refundAmountKobo, 101);
      assert.equal(preview.refundPercent, 100);

      const noCsrfCancel = await fetch(
        `${baseUrl}/api/bookings/${booking.reference}`,
        {
          method: "DELETE",
          headers: {
            Cookie: `event_ticketing_session=${apiSessions.get(baseUrl).attendee.sessionId}`,
          },
        },
      );
      assert.equal(noCsrfCancel.status, 403);
      assert.equal(repository.getBooking(booking.reference).status, "paid");

      const otherAttendee = repository.createUser({
        fullName: "Other Attendee",
        email: `other-${randomUUID()}@example.com`,
        passwordHash: "test-password-hash",
        role: "attendee",
      });
      const otherSession = new SessionService(repository).createSession(
        otherAttendee.id,
      );
      const forbiddenPreview = await fetch(
        `${baseUrl}/api/bookings/${booking.reference}/refund-preview`,
        {
          headers: {
            Cookie: `event_ticketing_session=${otherSession.sessionId}`,
          },
        },
      );
      assert.equal(forbiddenPreview.status, 403);

      const unauthenticatedPreview = await fetch(
        `${baseUrl}/api/bookings/${booking.reference}/refund-preview`,
      );
      assert.equal(unauthenticatedPreview.status, 401);

      const cancelResponse = await apiFetch(
        baseUrl,
        `/api/bookings/${booking.reference}`,
        {
          method: "DELETE",
        },
      );
      assert.equal(cancelResponse.status, 200);
      const refunded = (await cancelResponse.json()).data;
      assert.equal(refunded.status, "refunded");
      assert.equal(refunded.totalPriceKobo, 101);
      assert.equal(refunded.refundAmountKobo, preview.refundAmountKobo);
      assert.equal(refunded.refundedAt, new Date(now).toISOString());
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);

      const repeatCancel = await apiFetch(
        baseUrl,
        `/api/bookings/${booking.reference}`,
        {
          method: "DELETE",
        },
      );
      assert.equal(repeatCancel.status, 409);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    },
    new InMemoryRepository(),
    { clock },
  );
});

test("insufficient inventory rejects the booking without changing stored bookings or inventory", async () => {
  await withApiServer(async (baseUrl, repository) => {
    const { event, tier } = await createPublishedEvent(baseUrl, {
      tier: { name: "General", priceKobo: 500, capacity: 2 },
    });
    const invalidQuantity = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 0,
      },
    );
    assert.equal(invalidQuantity.status, 400);
    assert.equal((await invalidQuantity.json()).error.code, "VALIDATION");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    assert.equal(repository.getBookingReferenceLookup().size(), 0);

    const response = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 3,
      },
    );

    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, "SOLD_OUT");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    assert.equal(repository.getBookingReferenceLookup().size(), 0);
  });
});

test("duplicate booking references return 409 without reserving inventory or adding a booking", async () => {
  const repository = new InMemoryRepository();
  await withApiServer(
    async (baseUrl) => {
      const { event, tier } = await createPublishedEvent(baseUrl, {
        tier: { name: "General", priceKobo: 500, capacity: 4 },
      });
      const lookup = repository.getBookingReferenceLookup();
      const firstResponse = await postJson(
        baseUrl,
        `/api/events/${event.id}/bookings`,
        {
          tierId: tier.id,
          quantity: 1,
        },
      );
      assert.equal(firstResponse.status, 201);
      const firstBooking = (await firstResponse.json()).data;
      assert.equal(firstBooking.reference, "fixed-booking-reference");
      assert.equal(lookup.size(), 1);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);

      const duplicateResponse = await postJson(
        baseUrl,
        `/api/events/${event.id}/bookings`,
        {
          tierId: tier.id,
          quantity: 1,
        },
      );
      assert.equal(duplicateResponse.status, 409);
      assert.equal(
        (await duplicateResponse.json()).error.code,
        "DUPLICATE_REFERENCE",
      );
      assert.equal(lookup.size(), 1);
      assert.equal(
        repository.getBooking(firstBooking.reference).status,
        "pending",
      );
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    },
    repository,
    { referenceGenerator: () => "fixed-booking-reference" },
  );
});

test("draft events cannot be booked through the attendee API", async () => {
  await withApiServer(async (baseUrl, repository) => {
    const eventResponse = await postJson(baseUrl, "/api/events", {
      title: "Draft Event",
      city: "Lagos",
      venue: "Hall",
      date: "2027-01-15",
    });
    const event = (await eventResponse.json()).data;
    const tierResponse = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      {
        name: "General",
        priceKobo: 500,
        capacity: 2,
      },
    );
    const tier = (await tierResponse.json()).data;

    const response = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 1,
      },
    );
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, "INVALID_STATE");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    assert.equal(repository.getBookingReferenceLookup().size(), 0);
  });
});

test("expired bookings cannot be paid or cancelled through the API", async () => {
  await withApiServer(async (baseUrl, repository) => {
    const { event, tier } = await createPublishedEvent(baseUrl);
    const response = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      {
        tierId: tier.id,
        quantity: 1,
      },
    );
    const booking = (await response.json()).data;
    transitionBooking(repository.getBooking(booking.reference), "expired");

    const payment = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
    );
    const cancellation = await apiFetch(
      baseUrl,
      `/api/bookings/${booking.reference}`,
      {
        method: "DELETE",
      },
    );
    assert.equal(payment.status, 409);
    assert.equal((await payment.json()).error.code, "INVALID_STATE");
    assert.equal(cancellation.status, 409);
    assert.equal((await cancellation.json()).error.code, "INVALID_STATE");
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    assert.equal(repository.getBooking(booking.reference).status, "expired");
  });
});

test("malformed JSON and non-JSON request bodies return controlled errors", async () => {
  await withApiServer(async (baseUrl) => {
    const malformed = await apiFetch(baseUrl, "/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).error.code, "VALIDATION");

    const unsupported = await apiFetch(baseUrl, "/api/events", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    });
    assert.equal(unsupported.status, 415);
    assert.equal(
      (await unsupported.json()).error.code,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  });
});

test("oversized JSON requests return a 413 standard error envelope", async () => {
  await withApiServer(async (baseUrl) => {
    const body = JSON.stringify({ title: "x".repeat(1024 * 1024) });
    const response = await apiFetch(baseUrl, "/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    assert.equal(response.status, 413);
    assert.match(
      response.headers.get("content-type"),
      /^application\/json(?:;|$)/,
    );
    assert.deepEqual(await response.json(), {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds the allowed size.",
      },
    });
  });
});

test("chunked JSON requests exceeding the body limit return 413", async () => {
  await withApiServer(async (baseUrl) => {
    const session = apiSessions.get(baseUrl).organizer;

    const response = await sendChunkedRequest(
      baseUrl,
      "/api/events",
      ['{"title":"', "x".repeat(1024 * 1024), '"}'],
      {
        Cookie: `event_ticketing_session=${session.sessionId}`,
        "X-CSRF-Token": session.csrfToken,
      },
    );

    const responseChunks = [];
    for await (const chunk of response) {
      responseChunks.push(chunk);
    }

    const payload = JSON.parse(Buffer.concat(responseChunks).toString("utf8"));

    assert.equal(response.statusCode, 413);
    assert.equal(payload.error.code, "PAYLOAD_TOO_LARGE");
  });
});

test("unexpected API errors use the existing generic 500 boundary", async () => {
  const repository = new InMemoryRepository();
  const internalError = new Error(
    "in-memory store failed at C:\\private\\events.db",
  );
  repository.listEvents = () => {
    throw internalError;
  };
  const originalConsoleError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);

  try {
    await withApiServer(async (baseUrl) => {
      const response = await apiFetch(baseUrl, "/api/events");
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
        },
      });
      assert.ok(logged.some((args) => args.includes(internalError)));
    }, repository);
  } finally {
    console.error = originalConsoleError;
  }
});
