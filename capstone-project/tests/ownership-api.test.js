import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { createEvent, addTicketTier, publishEvent } from '../src/domain/event.js';
import { createBooking } from '../src/domain/booking.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';
import { createApiRouter } from '../src/http/router.js';
import { createApp } from '../src/server/app.js';
import { SessionService } from '../src/services/session-service.js';

function createIdentity(repository, sessionService, role) {
  const suffix = randomUUID();
  const user = repository.createUser({
    fullName: `Test ${role}`,
    email: `${role}-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role,
    organization: role === 'organizer' ? 'Test Events' : undefined,
  });
  return {
    ...user,
    ...sessionService.createSession(user.id),
  };
}

async function withOwnershipApi(run) {
  const repository = new InMemoryRepository();
  const sessionService = new SessionService(repository);
  const identities = {
    organizer: createIdentity(repository, sessionService, 'organizer'),
    otherOrganizer: createIdentity(repository, sessionService, 'organizer'),
    attendee: createIdentity(repository, sessionService, 'attendee'),
    otherAttendee: createIdentity(repository, sessionService, 'attendee'),
    staff: createIdentity(repository, sessionService, 'staff'),
  };
  const server = createServer(createApp({
    apiRouter: createApiRouter({ repository }),
  }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    await run(`http://127.0.0.1:${server.address().port}`, repository, identities);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function request(baseUrl, path, identity, options = {}) {
  const { csrfToken = identity?.csrfToken, ...fetchOptions } = options;
  const headers = { ...options.headers };
  if (identity) headers.Cookie = `event_ticketing_session=${identity.sessionId}`;
  const method = (fetchOptions.method ?? 'GET').toUpperCase();
  if (
    identity
    && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    && typeof csrfToken === 'string'
  ) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  return fetch(`${baseUrl}${path}`, { ...fetchOptions, headers });
}

function postJson(baseUrl, path, identity, body = {}, options = {}) {
  return request(baseUrl, path, identity, {
    ...options,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function assertCsrfRejected(baseUrl, method, path, identity, body = {}) {
  const tokens = [null, 'malformed', randomBytes(32).toString('base64url')];
  for (const csrfToken of tokens) {
    const response = method === 'DELETE'
      ? await request(baseUrl, path, identity, { method, csrfToken })
      : await postJson(baseUrl, path, identity, body, { csrfToken });
    assert.equal(response.status, 403, `${method} ${path} should reject CSRF token.`);
    assert.equal((await response.json()).error.code, 'INVALID_CSRF_TOKEN');
  }
}

async function createPublishedEvent(baseUrl, organizer, ownerId) {
  const created = await postJson(baseUrl, '/api/events', organizer, {
    title: 'Ownership Test Event',
    city: 'Lagos',
    venue: 'Community Hall',
    date: '2027-01-15T18:00:00.000Z',
    ownerId,
  });
  assert.equal(created.status, 201);
  const event = (await created.json()).data;
  const tierResponse = await postJson(
    baseUrl,
    `/api/events/${event.id}/tiers`,
    organizer,
    { name: 'General', priceKobo: 1000, capacity: 5 },
  );
  assert.equal(tierResponse.status, 201);
  const tier = (await tierResponse.json()).data;
  const published = await postJson(
    baseUrl,
    `/api/events/${event.id}/publish`,
    organizer,
  );
  assert.equal(published.status, 200);
  return { event, tier };
}

test('event creation and management require organizer ownership from the session', async () => {
  await withOwnershipApi(async (baseUrl, repository, users) => {
    const body = {
      title: 'Session-Owned Event',
      city: 'Lagos',
      venue: 'Community Hall',
      date: '2027-01-15T18:00:00.000Z',
      ownerId: users.otherOrganizer.id,
    };
    const unauthenticated = await postJson(baseUrl, '/api/events', undefined, body);
    assert.equal(unauthenticated.status, 401);
    assert.equal((await unauthenticated.json()).error.code, 'INVALID_SESSION');

    for (const identity of [users.attendee, users.staff]) {
      const forbidden = await postJson(baseUrl, '/api/events', identity, body);
      assert.equal(forbidden.status, 403);
      assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');
    }

    const created = await postJson(baseUrl, '/api/events', users.organizer, body);
    assert.equal(created.status, 201);
    const event = (await created.json()).data;
    assert.equal(event.ownerId, users.organizer.id);
    assert.equal(repository.getEvent(event.id).ownerId, users.organizer.id);

    const otherOwnerTier = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      users.otherOrganizer,
      { name: 'Forbidden', priceKobo: 1000, capacity: 1 },
    );
    assert.equal(otherOwnerTier.status, 403);

    const tier = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      users.organizer,
      { name: 'General', priceKobo: 1000, capacity: 2 },
    );
    assert.equal(tier.status, 201);

    const otherOwnerPublish = await postJson(
      baseUrl,
      `/api/events/${event.id}/publish`,
      users.otherOrganizer,
    );
    assert.equal(otherOwnerPublish.status, 403);
    const published = await postJson(
      baseUrl,
      `/api/events/${event.id}/publish`,
      users.organizer,
    );
    assert.equal(published.status, 200);

    const legacyEvent = createEvent({
      title: 'Legacy Public Event',
      city: 'Lagos',
      venue: 'Old Hall',
      date: '2027-01-16',
    });
    const legacyTier = createTicketTier({
      name: 'Legacy Tier',
      priceKobo: 500,
      capacity: 2,
    });
    addTicketTier(legacyEvent, legacyTier);
    publishEvent(legacyEvent);
    repository.addEvent(legacyEvent);
    const publicEvents = await request(baseUrl, '/api/events', undefined);
    assert.equal(publicEvents.status, 200);
    assert.ok((await publicEvents.json()).data.some(({ id }) => id === legacyEvent.id));

    const legacyManage = await postJson(
      baseUrl,
      `/api/events/${legacyEvent.id}/tiers`,
      users.organizer,
      { name: 'New Tier', priceKobo: 500, capacity: 1 },
    );
    assert.equal(legacyManage.status, 403);
  });
});

test('bookings are created, listed, viewed and changed only by their attendee', async () => {
  await withOwnershipApi(async (baseUrl, repository, users) => {
    const { event, tier } = await createPublishedEvent(
      baseUrl,
      users.organizer,
      users.otherOrganizer.id,
    );
    assert.equal(repository.getEvent(event.id).ownerId, users.organizer.id);

    const forbiddenOrganizerBooking = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      users.organizer,
      { tierId: tier.id, quantity: 1 },
    );
    assert.equal(forbiddenOrganizerBooking.status, 403);

    const first = await postJson(baseUrl, `/api/events/${event.id}/bookings`, users.attendee, {
      tierId: tier.id,
      quantity: 1,
      attendeeId: users.otherAttendee.id,
    });
    assert.equal(first.status, 201);
    const booking = (await first.json()).data;
    assert.equal(repository.getBooking(booking.reference).attendeeId, users.attendee.id);

    const myTickets = await request(baseUrl, '/api/bookings/mine', users.attendee);
    assert.equal(myTickets.status, 200);
    assert.equal(myTickets.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await myTickets.json()).data.map(({ reference }) => reference), [
      booking.reference,
    ]);
    const otherTickets = await request(baseUrl, '/api/bookings/mine', users.otherAttendee);
    assert.deepEqual((await otherTickets.json()).data, []);
    assert.equal((await request(baseUrl, '/api/bookings/mine', undefined)).status, 401);
    assert.equal((await request(baseUrl, '/api/bookings/mine', users.organizer)).status, 403);
    assert.equal((await request(baseUrl, '/api/bookings/mine', users.staff)).status, 403);

    for (const identity of [undefined, users.otherAttendee]) {
      const detail = await request(
        baseUrl,
        `/api/bookings/${booking.reference}`,
        identity,
      );
      assert.equal(detail.status, identity ? 403 : 401);
      assert.equal(detail.headers.get('cache-control'), 'no-store');

      const payment = await postJson(
        baseUrl,
        `/api/bookings/${booking.reference}/pay`,
        identity,
      );
      assert.equal(payment.status, identity ? 403 : 401);

      const cancellation = await request(
        baseUrl,
        `/api/bookings/${booking.reference}`,
        identity,
        { method: 'DELETE' },
      );
      assert.equal(cancellation.status, identity ? 403 : 401);
    }

    const paid = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
      users.attendee,
    );
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).data.status, 'paid');

    const second = await postJson(baseUrl, `/api/events/${event.id}/bookings`, users.attendee, {
      tierId: tier.id,
      quantity: 1,
    });
    const pending = (await second.json()).data;
    const cancelled = await request(
      baseUrl,
      `/api/bookings/${pending.reference}`,
      users.attendee,
      { method: 'DELETE' },
    );
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).data.status, 'cancelled');

    const publicEvents = await request(baseUrl, '/api/events', undefined);
    assert.equal(publicEvents.status, 200);
  });
});

test('legacy bookings with NULL attendees remain unavailable to attendee operations', async () => {
  await withOwnershipApi(async (baseUrl, repository, users) => {
    const event = createEvent({
      title: 'Legacy Booking Event',
      city: 'Lagos',
      venue: 'Old Hall',
      date: '2027-01-16',
    });
    const tier = createTicketTier({ name: 'Legacy Tier', priceKobo: 500, capacity: 2 });
    addTicketTier(event, tier);
    publishEvent(event);
    repository.addEvent(event);
    const legacyBooking = repository.transaction(() => {
      const booking = createBooking({
        event,
        tier,
        quantity: 1,
        referenceGenerator: () => 'legacy-unowned-booking',
        referenceLookup: repository.getBookingReferenceLookup(),
        reserveInventory: (targetEvent, targetTier, quantity) => (
          repository.reserveInventory(targetEvent, targetTier, quantity)
        ),
        releaseInventory: (targetEvent, targetTier, quantity) => (
          repository.releaseInventory(targetEvent, targetTier, quantity)
        ),
      });
      repository.saveEvent(event);
      return booking;
    });

    const tickets = await request(baseUrl, '/api/bookings/mine', users.attendee);
    assert.deepEqual((await tickets.json()).data, []);
    for (const action of [
      request(baseUrl, `/api/bookings/${legacyBooking.reference}`, users.attendee),
      postJson(baseUrl, `/api/bookings/${legacyBooking.reference}/pay`, users.attendee),
      request(
        baseUrl,
        `/api/bookings/${legacyBooking.reference}`,
        users.attendee,
        { method: 'DELETE' },
      ),
    ]) {
      const response = await action;
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'FORBIDDEN');
    }
    assert.equal(repository.getBooking(legacyBooking.reference).attendeeId, null);
  });
});

test('all authenticated state-changing routes reject missing, malformed and incorrect CSRF tokens', async () => {
  await withOwnershipApi(async (baseUrl, repository, users) => {
    const eventBody = {
      title: 'CSRF Protection Event',
      city: 'Lagos',
      venue: 'Community Hall',
      date: '2027-01-15T18:00:00.000Z',
    };
    await assertCsrfRejected(baseUrl, 'POST', '/api/events', users.organizer, eventBody);
    assert.equal(repository.listEvents().length, 0);

    const created = await postJson(baseUrl, '/api/events', users.organizer, eventBody);
    assert.equal(created.status, 201);
    const event = (await created.json()).data;
    await assertCsrfRejected(
      baseUrl,
      'POST',
      `/api/events/${event.id}/tiers`,
      users.organizer,
      { name: 'General', priceKobo: 1000, capacity: 4 },
    );
    assert.deepEqual(repository.getEvent(event.id).tiers, []);
    const tierResponse = await postJson(
      baseUrl,
      `/api/events/${event.id}/tiers`,
      users.organizer,
      { name: 'General', priceKobo: 1000, capacity: 4 },
    );
    assert.equal(tierResponse.status, 201);
    const tier = (await tierResponse.json()).data;

    await assertCsrfRejected(
      baseUrl,
      'POST',
      `/api/events/${event.id}/publish`,
      users.organizer,
    );
    assert.equal(repository.getEvent(event.id).publicationStatus, 'draft');
    const published = await postJson(
      baseUrl,
      `/api/events/${event.id}/publish`,
      users.organizer,
    );
    assert.equal(published.status, 200);

    const bookingBody = { tierId: tier.id, quantity: 1 };
    await assertCsrfRejected(
      baseUrl,
      'POST',
      `/api/events/${event.id}/bookings`,
      users.attendee,
      bookingBody,
    );
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    assert.equal(repository.getBookingReferenceLookup().size(), 0);

    const first = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      users.attendee,
      bookingBody,
    );
    const firstBooking = (await first.json()).data;
    assert.equal(first.status, 201);
    await assertCsrfRejected(
      baseUrl,
      'POST',
      `/api/bookings/${firstBooking.reference}/pay`,
      users.attendee,
    );
    assert.equal(repository.getBooking(firstBooking.reference).status, 'pending');
    const paid = await postJson(
      baseUrl,
      `/api/bookings/${firstBooking.reference}/pay`,
      users.attendee,
    );
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).data.status, 'paid');

    const second = await postJson(
      baseUrl,
      `/api/events/${event.id}/bookings`,
      users.attendee,
      bookingBody,
    );
    const secondBooking = (await second.json()).data;
    assert.equal(second.status, 201);
    await assertCsrfRejected(
      baseUrl,
      'DELETE',
      `/api/bookings/${secondBooking.reference}`,
      users.attendee,
    );
    assert.equal(repository.getBooking(secondBooking.reference).status, 'pending');
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 2);

    const cancelled = await request(
      baseUrl,
      `/api/bookings/${secondBooking.reference}`,
      users.attendee,
      { method: 'DELETE' },
    );
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).data.status, 'cancelled');
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);

    const publicHead = await request(baseUrl, '/api/events', undefined, { method: 'HEAD' });
    assert.equal(publicHead.status, 200);
  });
});
