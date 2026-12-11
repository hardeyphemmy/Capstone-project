import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { BookingService } from '../src/services/booking-service.js';
import { EventService } from '../src/services/event-service.js';

const START = Date.parse('2027-01-01T12:00:00.000Z');
const HOLD_MS = 5 * 60 * 1000;

class TestClock {
  time = START;
  now() { return this.time; }
  advance(milliseconds) { this.time += milliseconds; }
}

const REPOSITORIES = [
  ['in-memory', () => new InMemoryRepository()],
  ['SQLite', (dbPath) => new SQLiteRepository({ dbPath })],
];

async function makeBooking(repository, clock, { suffix = '1', logger = console } = {}) {
  const attendee = repository.createUser({
    fullName: 'Test Attendee',
    email: `expiry-attendee-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'attendee',
  });
  const organizer = repository.createUser({
    fullName: 'Test Organizer',
    email: `expiry-organizer-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'organizer',
    organization: 'Test Events',
  });
  const events = new EventService(repository);
  const event = await events.create({
    title: 'Expiry Test', city: 'Lagos', venue: 'Test Hall',
    date: '2027-02-01T12:00:00.000Z',
  }, organizer);
  const tier = await events.addTier(event.id, {
    name: 'General', priceKobo: 2500, capacity: 4,
  }, organizer);
  await events.publish(event.id, organizer);
  const service = new BookingService(repository, {
    referenceGenerator: () => `EXP-${suffix}`,
    clock,
    logger,
  });
  const booking = await service.create(event.id, { tierId: tier.id, quantity: 2 }, attendee);
  return { attendee, eventId: event.id, tierId: tier.id, booking, service };
}

for (const [name, createRepository] of REPOSITORIES) {
  test(`${name}: expiry timestamp is deterministic, and due holds release inventory once`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { eventId, tierId, booking, service } = await makeBooking(repository, clock);

    assert.equal(booking.createdAt, new Date(START).toISOString());
    assert.equal(Date.parse(booking.expiresAt) - Date.parse(booking.createdAt), HOLD_MS);
    assert.equal(repository.getEvent(eventId).tiers[0].sold, 2);
    assert.equal(await service.expireDueBookings(), 0);

    clock.advance(HOLD_MS);
    assert.equal(await service.expireDueBookings(), 1);
    assert.equal(await service.expireDueBookings(), 0);
    assert.equal(repository.getBooking(booking.reference).status, 'expired');
    assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 0);
  });

  test(`${name}: payment at expiry commits expiry and cannot keep the hold`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-pay-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, eventId, booking, service } = await makeBooking(repository, clock);
    clock.advance(HOLD_MS);

    await assert.rejects(service.pay(booking.reference, attendee), { code: 'CHECKOUT_EXPIRED' });
    assert.equal(repository.getBooking(booking.reference).status, 'expired');
    assert.equal(repository.getEvent(eventId).tiers[0].sold, 0);
  });

  test(`${name}: cancellation at expiry expires the booking instead of cancelling it`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-cancel-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, eventId, booking, service } = await makeBooking(repository, clock);
    clock.advance(HOLD_MS);

    await assert.rejects(service.cancel(booking.reference, attendee), { code: 'INVALID_STATE' });
    assert.equal(repository.getBooking(booking.reference).status, 'expired');
    assert.equal(repository.getEvent(eventId).tiers[0].sold, 0);
  });

  test(`${name}: refund preview rejects pending bookings at and after expiry without mutation`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-preview-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, eventId, tierId, booking, service } = await makeBooking(repository, clock);
    const beforeExpiry = HOLD_MS - 1;

    clock.advance(beforeExpiry);
    const actionable = await service.previewRefund(booking.reference, attendee);
    assert.equal(actionable.status, 'pending');
    assert.equal(actionable.refundAmountKobo, 0);
    assert.equal(repository.getBooking(booking.reference).status, 'pending');
    assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 2);

    for (const delta of [1, 1]) {
      clock.advance(delta);
      await assert.rejects(service.previewRefund(booking.reference, attendee), { code: 'INVALID_STATE' });
      assert.equal(repository.getBooking(booking.reference).status, 'pending');
      assert.equal(booking.status, 'pending');
      assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 2);
    }
  });

  test(`${name}: payment before expiry wins and later expiry does not release inventory`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-paid-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, eventId, booking, service } = await makeBooking(repository, clock);
    clock.advance(HOLD_MS - 1);

    assert.equal((await service.pay(booking.reference, attendee)).status, 'paid');
    clock.advance(1);
    assert.equal(await service.expireDueBookings(), 0);
    assert.equal(repository.getEvent(eventId).tiers[0].sold, 2);
  });

  test(`${name}: simultaneous due-expiry attempts release each booking once`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-race-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { eventId, booking, service } = await makeBooking(repository, clock);
    clock.advance(HOLD_MS);

    const results = await Promise.all([
      service.expireDueBookings(),
      service.expireDueBookings(),
    ]);
    assert.equal(results.reduce((sum, count) => sum + count, 0), 1);
    assert.equal(repository.getBooking(booking.reference).status, 'expired');
    assert.equal(repository.getEvent(eventId).tiers[0].sold, 0);
  });
}

test('legacy SQLite bookings without timestamps remain unchanged and are not expired', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gatherly-legacy-booking-'));
  const repository = new SQLiteRepository({ dbPath: join(directory, 'test.sqlite') });
  t.after(async () => {
    repository.close();
    await rm(directory, { recursive: true, force: true });
  });
  const clock = new TestClock();
  const { booking, service } = await makeBooking(repository, clock);
  const stored = repository.getBooking(booking.reference);
  delete stored.createdAt;
  delete stored.expiresAt;
  repository.saveBooking(stored);
  assert.equal(await service.expireDueBookings(), 0);
  assert.equal(repository.getBooking(booking.reference).status, 'pending');
  assert.equal(repository.getBooking(booking.reference).expiresAt, undefined);
});

test('in-memory expiry rolls back booking and inventory after a post-release failure, then retries', async (t) => {
  const repository = new InMemoryRepository();
  const clock = new TestClock();
  const failures = [];
  const { eventId, tierId, booking, service } = await makeBooking(repository, clock, {
    logger: { error: (...args) => failures.push(args) },
  });
  const originalSaveEvent = repository.saveEvent.bind(repository);
  let failNextSave = true;
  repository.saveEvent = (event) => {
    if (failNextSave) {
      failNextSave = false;
      throw new Error('injected saveEvent failure after inventory release');
    }
    return originalSaveEvent(event);
  };
  clock.advance(HOLD_MS);

  assert.equal(await service.expireDueBookings(), 0);
  assert.equal(failures.length, 1);
  assert.match(failures[0][0], new RegExp(booking.reference));
  assert.match(failures[0][1].message, /injected saveEvent failure/);
  assert.equal(booking.status, 'pending');
  assert.equal(repository.getBooking(booking.reference), booking);
  assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 2);

  assert.equal(await service.expireDueBookings(), 1);
  assert.equal(booking.status, 'expired');
  assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 0);
});

test('one failed in-memory expiry does not block later due bookings', async (t) => {
  const repository = new InMemoryRepository();
  const clock = new TestClock();
  const failures = [];
  const first = await makeBooking(repository, clock, {
    suffix: 'first', logger: { error: (...args) => failures.push(args) },
  });
  const second = await makeBooking(repository, clock, {
    suffix: 'second', logger: { error: (...args) => failures.push(args) },
  });
  const originalSaveEvent = repository.saveEvent.bind(repository);
  let failed = false;
  repository.saveEvent = (event) => {
    if (!failed && event.id === first.eventId) {
      failed = true;
      throw new Error('injected first booking failure');
    }
    return originalSaveEvent(event);
  };
  clock.advance(HOLD_MS);

  assert.equal(await first.service.expireDueBookings(), 1);
  assert.equal(failures.length, 1);
  assert.equal(repository.getBooking(first.booking.reference).status, 'pending');
  assert.equal(repository.getBooking(second.booking.reference).status, 'expired');
  assert.equal(repository.getEvent(first.eventId).tiers[0].sold, 2);
  assert.equal(repository.getEvent(second.eventId).tiers[0].sold, 0);
  assert.equal(await first.service.expireDueBookings(), 1);
  assert.equal(repository.getBooking(first.booking.reference).status, 'expired');
});

test('SQLite rollback restores retained cached booking objects and leaves inventory intact', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gatherly-expiry-cache-'));
  const dbPath = join(directory, 'test.sqlite');
  const repository = new SQLiteRepository({ dbPath });
  let triggerDatabase;
  t.after(async () => {
    triggerDatabase?.close();
    repository.close();
    await rm(directory, { recursive: true, force: true });
  });
  const clock = new TestClock();
  const failures = [];
  const { eventId, tierId, booking, service } = await makeBooking(repository, clock, {
    logger: { error: (...args) => failures.push(args) },
  });
  triggerDatabase = new DatabaseSync(dbPath);
  triggerDatabase.exec(`
    CREATE TRIGGER fail_expiry_update
    BEFORE UPDATE OF status ON bookings
    WHEN NEW.status = 'expired'
    BEGIN
      SELECT RAISE(ABORT, 'injected expiry persistence failure');
    END;
  `);
  clock.advance(HOLD_MS);

  assert.equal(await service.expireDueBookings(), 0);
  assert.equal(failures.length, 1);
  assert.match(failures[0][1].message, /injected expiry persistence failure/);
  assert.equal(booking.status, 'pending');
  assert.equal(repository.getBooking(booking.reference), booking);
  assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 2);

  triggerDatabase.exec('DROP TRIGGER fail_expiry_update');
  assert.equal(await service.expireDueBookings(), 1);
  assert.equal(booking.status, 'expired');
  assert.equal(repository.getEvent(eventId).tiers.find((tier) => tier.id === tierId).sold, 0);
});
