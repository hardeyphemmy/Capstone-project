import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { createApiRouter } from '../src/http/router.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { createApp } from '../src/server/app.js';
import { createEvent, addTicketTier, publishEvent } from '../src/domain/event.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';
import { BookingService } from '../src/services/booking-service.js';

function postJson(baseUrl, path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('SQLite transactions reject async callbacks before invocation and recover from thenables', () => {
  const repository = new SQLiteRepository({ dbPath: ':memory:' });
  try {
    let asyncCallbackInvoked = false;
    assert.throws(
      () => repository.transaction(async function () {
        asyncCallbackInvoked = true;
      }),
      {
        name: 'TypeError',
        message: 'SQLiteRepository.transaction accepts synchronous callbacks only.',
      },
    );
    assert.equal(asyncCallbackInvoked, false);

    let thenableInvoked = false;
    assert.throws(
      () => repository.transaction(() => ({
        then() {
          thenableInvoked = true;
        },
      })),
      {
        name: 'TypeError',
        message: 'SQLite transaction callbacks must be synchronous.',
      },
    );
    assert.equal(thenableInvoked, false);

    const event = createEvent({
      title: 'Transaction Recovery',
      city: 'Lagos',
      venue: 'Community Hall',
      date: '2027-01-15T18:00:00.000Z',
    });
    repository.transaction(() => repository.addEvent(event));
    assert.equal(repository.getEvent(event.id).title, 'Transaction Recovery');
  } finally {
    repository.close();
  }
});

async function withApiServer(repository, run) {
  const server = createServer(createApp({
    apiRouter: createApiRouter({ repository }),
  }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    return await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('SQLite data and booking state survive server and repository restarts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-persistence-'));
  const dbPath = join(directory, 'events.sqlite');
  t.after(() => rm(directory, { recursive: true, force: true }));

  let eventId;
  let tierId;
  let reference;
  const firstRepository = new SQLiteRepository({ dbPath });
  try {
    await withApiServer(firstRepository, async (baseUrl) => {
      const eventResponse = await postJson(baseUrl, '/api/events', {
        title: 'Persistent Event',
        city: 'Lagos',
        venue: 'Community Hall',
        date: '2027-01-15T18:00:00.000Z',
      });
      assert.equal(eventResponse.status, 201);
      const event = (await eventResponse.json()).data;
      eventId = event.id;

      const tierResponse = await postJson(baseUrl, `/api/events/${eventId}/tiers`, {
        name: 'General',
        priceKobo: 1500,
        capacity: 3,
      });
      assert.equal(tierResponse.status, 201);
      tierId = (await tierResponse.json()).data.id;

      const publishResponse = await postJson(baseUrl, `/api/events/${eventId}/publish`);
      assert.equal(publishResponse.status, 200);

      const bookingResponse = await postJson(baseUrl, `/api/events/${eventId}/bookings`, {
        tierId,
        quantity: 2,
      });
      assert.equal(bookingResponse.status, 201);
      reference = (await bookingResponse.json()).data.reference;
    });
  } finally {
    firstRepository.close();
  }

  const reopenedRepository = new SQLiteRepository({ dbPath });
  try {
    await withApiServer(reopenedRepository, async (baseUrl) => {
      const searchResponse = await fetch(`${baseUrl}/api/events?text=persistent`);
      assert.equal(searchResponse.status, 200);
      const results = (await searchResponse.json()).data;
      assert.equal(results.length, 1);
      assert.equal(results[0].id, eventId);
      assert.equal(results[0].tiers[0].id, tierId);
      assert.equal(results[0].tiers[0].sold, 2);

      const booking = reopenedRepository.getBooking(reference);
      assert.equal(booking.status, 'pending');
      assert.equal(booking.totalPriceKobo, 3000);

      const paymentResponse = await postJson(
        baseUrl,
        `/api/bookings/${reference}/pay`,
      );
      assert.equal(paymentResponse.status, 200);
      assert.equal((await paymentResponse.json()).data.status, 'paid');
      assert.equal(reopenedRepository.getBooking(reference).status, 'paid');
    });
  } finally {
    reopenedRepository.close();
  }
});

test('SQLite duplicate references do not persist a second booking or inventory change', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-duplicate-'));
  const dbPath = join(directory, 'events.sqlite');
  t.after(() => rm(directory, { recursive: true, force: true }));

  const repository = new SQLiteRepository({ dbPath });
  const event = createEvent({
    title: 'Duplicate Reference Event',
    city: 'Lagos',
    venue: 'Community Hall',
    date: '2027-01-15T18:00:00.000Z',
  });
  const tier = createTicketTier({ name: 'General', priceKobo: 1000, capacity: 4 });
  addTicketTier(event, tier);
  publishEvent(event);
  repository.addEvent(event);

  try {
    const service = new BookingService(repository, {
      referenceGenerator: () => 'duplicate-reference',
    });
    const firstBooking = await service.create(event.id, { tierId: tier.id, quantity: 1 });
    await assert.rejects(
      service.create(event.id, { tierId: tier.id, quantity: 1 }),
      { code: 'DUPLICATE_REFERENCE' },
    );

    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    assert.equal(repository.getBookingReferenceLookup().size(), 1);
    assert.equal(repository.getBooking(firstBooking.reference).status, 'pending');
  } finally {
    repository.close();
  }
});

test('failed SQLite booking insertion rolls back the reserved inventory', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-booking-rollback-'));
  const dbPath = join(directory, 'events.sqlite');
  t.after(() => rm(directory, { recursive: true, force: true }));

  const repository = new SQLiteRepository({ dbPath });
  try {
    const event = createEvent({
      title: 'Rollback Event',
      city: 'Lagos',
      venue: 'Community Hall',
      date: '2027-01-15T18:00:00.000Z',
    });
    const tier = createTicketTier({ name: 'General', priceKobo: 1000, capacity: 2 });
    addTicketTier(event, tier);
    publishEvent(event);
    repository.addEvent(event);

    const triggerDatabase = new DatabaseSync(dbPath);
    try {
      triggerDatabase.exec(`
        CREATE TRIGGER fail_booking_insert
        BEFORE INSERT ON bookings
        WHEN NEW.reference = 'forced-insert-failure'
        BEGIN
          SELECT RAISE(ABORT, 'injected booking insert failure');
        END;

        CREATE TRIGGER fail_inventory_compensation
        BEFORE UPDATE OF sold ON ticket_tiers
        WHEN NEW.sold < OLD.sold
        BEGIN
          SELECT RAISE(ABORT, 'injected inventory compensation failure');
        END;
      `);
    } finally {
      triggerDatabase.close();
    }

    const failingService = new BookingService(repository, {
      referenceGenerator: () => 'forced-insert-failure',
    });
    await assert.rejects(
      failingService.create(event.id, { tierId: tier.id, quantity: 1 }),
      /injected inventory compensation failure/,
    );
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    assert.equal(repository.getBookingReferenceLookup().size(), 0);

    const workingService = new BookingService(repository, {
      referenceGenerator: () => 'valid-after-rollback',
    });
    const booking = await workingService.create(event.id, { tierId: tier.id, quantity: 1 });
    assert.equal(booking.reference, 'valid-after-rollback');
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    assert.equal(repository.getBookingReferenceLookup().size(), 1);
  } finally {
    repository.close();
  }
});

test('50 independent SQLite connections cannot oversell the last ticket', { timeout: 30000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-concurrency-'));
  const dbPath = join(directory, 'events.sqlite');
  const workers = [];
  t.after(async () => {
    await Promise.all(workers.map(async (worker) => {
      if (worker.threadId !== -1) await worker.terminate();
    }));
    await rm(directory, { recursive: true, force: true });
  });

  const seedRepository = new SQLiteRepository({ dbPath });
  const event = createEvent({
    title: 'Concurrency Event',
    city: 'Lagos',
    venue: 'Community Hall',
    date: '2027-01-15T18:00:00.000Z',
  });
  const tier = createTicketTier({ name: 'Last Seat', priceKobo: 1000, capacity: 1 });
  addTicketTier(event, tier);
  publishEvent(event);
  seedRepository.addEvent(event);
  seedRepository.close();

  for (let index = 0; index < 50; index += 1) {
    workers.push(new Worker(
      new URL('./helpers/sqlite-booking-worker.js', import.meta.url),
      { workerData: { dbPath, eventId: event.id, tierId: tier.id } },
    ));
  }

  const exitPromises = workers.map((worker) => once(worker, 'exit'));
  const readyMessages = await Promise.all(
    workers.map((worker) => once(worker, 'message')),
  );
  assert.ok(readyMessages.every(([message]) => message.type === 'ready'));

  const resultPromises = workers.map((worker) => once(worker, 'message'));
  for (const worker of workers) worker.postMessage({ type: 'book' });
  const results = (await Promise.all(resultPromises)).map(([message]) => message);
  const exits = await Promise.all(exitPromises);
  assert.ok(exits.every(([code]) => code === 0));

  assert.equal(results.filter((result) => result.outcome === 'booked').length, 1);
  assert.equal(
    results.filter((result) => result.outcome === 'rejected' && result.code === 'SOLD_OUT').length,
    49,
  );
  assert.ok(results.every((result) => (
    result.outcome === 'booked'
    || (result.outcome === 'rejected' && result.code === 'SOLD_OUT')
  )));

  const verificationRepository = new SQLiteRepository({ dbPath });
  try {
    assert.equal(verificationRepository.getEvent(event.id).tiers[0].sold, 1);
    assert.equal(verificationRepository.getBookingReferenceLookup().size(), 1);
  } finally {
    verificationRepository.close();
  }
});
