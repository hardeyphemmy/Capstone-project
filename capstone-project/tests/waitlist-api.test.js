import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { createApiRouter } from '../src/http/router.js';
import { createApp } from '../src/server/app.js';
import { BookingService } from '../src/services/booking-service.js';
import { EventService } from '../src/services/event-service.js';
import { SessionService } from '../src/services/session-service.js';
import { WAITLIST_OFFER_DURATION_MS } from '../src/services/waitlist-service.js';

test('waitlist API requires attendee authorization and CSRF, scopes offers by owner, and accepts once', async (t) => {
  const repository = new InMemoryRepository();
  const attendee = (name, role = 'attendee') => repository.createUser({
    fullName: name,
    email: `${name.toLowerCase().replaceAll(' ', '-')}-${randomUUID()}@example.com`,
    passwordHash: 'test-password-hash',
    role,
    ...(role === 'organizer' ? { organization: 'Test Events' } : {}),
  });
  const holder = attendee('Holder');
  const first = attendee('First Attendee');
  const second = attendee('Second Attendee');
  const organizer = attendee('Organizer', 'organizer');
  const sessions = new SessionService(repository);
  const identities = {
    first: sessions.createSession(first.id),
    second: sessions.createSession(second.id),
    organizer: sessions.createSession(organizer.id),
  };
  const eventService = new EventService(repository);
  const event = await eventService.create({
    title: 'Waitlist API', city: 'Lagos', venue: 'Hall', date: '2027-02-01T12:00:00.000Z',
  }, organizer);
  const tier = await eventService.addTier(event.id, { name: 'General', priceKobo: 1500, capacity: 1 }, organizer);
  await eventService.publish(event.id, organizer);
  let now = Date.parse('2027-01-01T12:00:00.000Z');
  const clock = { now: () => now };
  const bookingService = new BookingService(repository, { clock, referenceGenerator: () => 'API-HOLDER' });
  const heldBooking = await bookingService.create(event.id, { tierId: tier.id, quantity: 1 }, holder);
  const server = createServer(createApp({
    apiRouter: createApiRouter({ repository, clock, referenceGenerator: () => 'API-WAITLIST-BOOKING' }),
  }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cookie = (identity) => `event_ticketing_session=${identity.sessionId}`;
  const post = (path, identity, body, csrf = identity?.csrfToken) => fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(identity ? { Cookie: cookie(identity) } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: JSON.stringify(body),
  });

  assert.equal((await post('/api/waitlist', null, { eventId: event.id, tierId: tier.id, quantity: 1 })).status, 401);
  assert.equal((await post('/api/waitlist', identities.organizer, { eventId: event.id, tierId: tier.id, quantity: 1 })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/waitlist/offers`, {
    headers: { Cookie: cookie(identities.organizer) },
  })).status, 403);
  const impossibleQuantity = await post('/api/waitlist', identities.first, {
    eventId: event.id, tierId: tier.id, quantity: 2,
  });
  assert.equal(impossibleQuantity.status, 400);
  assert.equal((await impossibleQuantity.json()).error.code, 'VALIDATION');
  const joinA = await post('/api/waitlist', identities.first, { eventId: event.id, tierId: tier.id, quantity: 1 });
  assert.equal(joinA.status, 201);
  const entryA = (await joinA.json()).data.entry;
  assert.equal((await post('/api/waitlist', identities.first, { eventId: event.id, tierId: tier.id, quantity: 1 })).status, 409);
  const joinB = await post('/api/waitlist', identities.second, { eventId: event.id, tierId: tier.id, quantity: 1 });
  assert.equal(joinB.status, 201);

  await bookingService.cancel(heldBooking.reference, holder);
  const responseA = await fetch(`${baseUrl}/api/waitlist/offers`, { headers: { Cookie: cookie(identities.first) } });
  assert.equal(responseA.status, 200);
  const [offer] = (await responseA.json()).data;
  assert.ok(offer);
  const responseB = await fetch(`${baseUrl}/api/waitlist/offers`, { headers: { Cookie: cookie(identities.second) } });
  assert.deepEqual((await responseB.json()).data, []);

  now += WAITLIST_OFFER_DURATION_MS;
  const lateResponseA = await fetch(`${baseUrl}/api/waitlist/offers`, { headers: { Cookie: cookie(identities.first) } });
  assert.deepEqual((await lateResponseA.json()).data, []);
  const lateResponseB = await fetch(`${baseUrl}/api/waitlist/offers`, { headers: { Cookie: cookie(identities.second) } });
  assert.deepEqual((await lateResponseB.json()).data, []);
  assert.equal(repository.getWaitlistOffer(offer.id).status, 'active');
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
  assert.equal(repository.getWaitlistEntry(entryA.id).status, 'offered');

  await assert.rejects(bookingService.waitlistService.accept(offer.id, first), { code: 'INVALID_STATE' });
  assert.equal(repository.getWaitlistOffer(offer.id).status, 'active');
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
  assert.equal(await bookingService.waitlistService.processExpiredOffers(), 1);
  const advancedResponseB = await fetch(`${baseUrl}/api/waitlist/offers`, { headers: { Cookie: cookie(identities.second) } });
  const advancedOffers = (await advancedResponseB.json()).data;
  assert.equal(advancedOffers.length, 1);
  assert.equal(repository.getWaitlistOffer(offer.id).status, 'expired');
  assert.equal(repository.getWaitlistEntry(entryA.id).status, 'expired');
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);

  const [nextOffer] = advancedOffers;
  assert.equal((await post(`/api/waitlist/offers/${nextOffer.id}/accept`, identities.first, {})).status, 403);
  assert.equal((await post(`/api/waitlist/offers/${nextOffer.id}/accept`, identities.second, {}, null)).status, 403);
  const accepted = await post(`/api/waitlist/offers/${nextOffer.id}/accept`, identities.second, {});
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).data.status, 'pending');
  assert.equal(repository.getWaitlistEntry(nextOffer.waitlistEntryId).status, 'fulfilled');
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
});
