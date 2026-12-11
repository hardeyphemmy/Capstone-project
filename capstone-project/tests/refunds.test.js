import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { BookingService } from '../src/services/booking-service.js';
import { EventService } from '../src/services/event-service.js';
import { calculateRefund } from '../src/domain/refund-policy.js';

const BASE_NOW = Date.parse('2027-01-01T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const REPOSITORIES = [
  ['in-memory', () => new InMemoryRepository()],
  ['SQLite', (dbPath) => new SQLiteRepository({ dbPath })],
];

class TestClock {
  time = BASE_NOW;
  now() { return this.time; }
  set(time) { this.time = time; }
}

async function makePaidBooking(repository, clock, {
  suffix = 'test',
  totalPriceKobo = 101,
  eventStartsAt = new Date(BASE_NOW + 10 * DAY_MS).toISOString(),
} = {}) {
  const attendee = repository.createUser({
    fullName: 'Refund Attendee',
    email: `refund-attendee-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'attendee',
  });
  const organizer = repository.createUser({
    fullName: 'Refund Organizer',
    email: `refund-organizer-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'organizer',
    organization: 'Refund Tests',
  });
  const eventService = new EventService(repository);
  const event = await eventService.create({
    title: 'Refund Policy Test',
    city: 'Lagos',
    venue: 'Test Hall',
    date: eventStartsAt,
  }, organizer);
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceKobo: totalPriceKobo,
    capacity: 3,
  }, organizer);
  await eventService.publish(event.id, organizer);
  const bookingService = new BookingService(repository, {
    referenceGenerator: () => `refund-${suffix}`,
    clock,
    logger: { error() {} },
  });
  const booking = await bookingService.create(event.id, {
    tierId: tier.id,
    quantity: 1,
  }, attendee);
  await bookingService.pay(booking.reference, attendee);
  return { attendee, event, tier, booking, bookingService };
}

const BOUNDARIES = [
  ['exactly 7 days', 7 * DAY_MS, 100, 101],
  ['just under 7 days', 7 * DAY_MS - 1, 50, 50],
  ['exactly 2 days', 2 * DAY_MS, 50, 50],
  ['just under 2 days', 2 * DAY_MS - 1, 0, 0],
];

test('refund calculation for explicit timezone timestamps is process-timezone independent', () => {
  const originalTimezone = process.env.TZ;
  const results = [];
  try {
    for (const timezone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo']) {
      process.env.TZ = timezone;
      results.push(calculateRefund(
        101,
        '2027-01-08T14:59:59.999+03:00',
        Date.parse('2027-01-01T12:00:00Z'),
      ));
    }
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
  assert.deepEqual(results, Array(3).fill({ refundAmountKobo: 50, refundPercent: 50 }));
});

test('refund policy rejects legacy timezone-less date-time values as ambiguous', () => {
  assert.throws(
    () => calculateRefund(101, '2027-01-08T18:00:00', Date.parse('2027-01-01T12:00:00Z')),
    { code: 'VALIDATION' },
  );
});

for (const [repositoryName, createRepository] of REPOSITORIES) {
  for (const [boundary, remainingMs, expectedPercent, expectedAmount] of BOUNDARIES) {
    test(`${repositoryName}: refund preview and record agree at ${boundary}`, async (t) => {
      const directory = await mkdtemp(join(tmpdir(), 'gatherly-refund-boundary-'));
      const repository = createRepository(join(directory, 'test.sqlite'));
      t.after(async () => {
        repository.close?.();
        await rm(directory, { recursive: true, force: true });
      });
      const clock = new TestClock();
      const eventStartsAt = new Date(BASE_NOW + remainingMs).toISOString();
      const { attendee, event, tier, booking, bookingService } = await makePaidBooking(
        repository,
        clock,
        { suffix: `${repositoryName}-${boundary.replaceAll(' ', '-')}`, eventStartsAt },
      );
      clock.set(Date.parse(eventStartsAt) - remainingMs);

      const preview = await bookingService.previewRefund(booking.reference, attendee);
      assert.equal(preview.refundPercent, expectedPercent);
      assert.equal(preview.refundAmountKobo, expectedAmount);
      const refunded = await bookingService.cancel(booking.reference, attendee);
      assert.equal(refunded.status, 'refunded');
      assert.equal(refunded.totalPriceKobo, 101);
      assert.equal(refunded.refundAmountKobo, preview.refundAmountKobo);
      assert.equal(refunded.refundedAt, new Date(clock.now()).toISOString());
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
      assert.equal(tier.sold, 0);
    });
  }

  test(`${repositoryName}: pending cancellation releases seats without a refund record`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-refund-pending-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const attendee = repository.createUser({
      fullName: 'Pending Attendee', email: 'pending-refund@example.com',
      passwordHash: 'test-password-hash', role: 'attendee',
    });
    const organizer = repository.createUser({
      fullName: 'Pending Organizer', email: 'pending-organizer@example.com',
      passwordHash: 'test-password-hash', role: 'organizer', organization: 'Test',
    });
    const eventService = new EventService(repository);
    const event = await eventService.create({
      title: 'Pending Cancel', city: 'Lagos', venue: 'Hall',
      date: new Date(BASE_NOW + 10 * DAY_MS).toISOString(),
    }, organizer);
    const tier = await eventService.addTier(event.id, {
      name: 'General', priceKobo: 501, capacity: 1,
    }, organizer);
    await eventService.publish(event.id, organizer);
    const bookingService = new BookingService(repository, { clock });
    const booking = await bookingService.create(event.id, { tierId: tier.id, quantity: 1 }, attendee);

    const preview = await bookingService.previewRefund(booking.reference, attendee);
    assert.equal(preview.refundAmountKobo, 0);
    const cancelled = await bookingService.cancel(booking.reference, attendee);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.totalPriceKobo, 501);
    assert.equal(Object.hasOwn(cancelled, 'refundAmountKobo'), false);
    assert.equal(Object.hasOwn(cancelled, 'refundedAt'), false);
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
  });

  test(`${repositoryName}: ownership and repeated cancellation prevent duplicate refunds`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-refund-owner-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, event, booking, bookingService } = await makePaidBooking(
      repository, clock, { suffix: `owner-${repositoryName}` },
    );
    const otherAttendee = repository.createUser({
      fullName: 'Other Attendee', email: `other-refund-${repositoryName}@example.com`,
      passwordHash: 'test-password-hash', role: 'attendee',
    });
    await assert.rejects(bookingService.previewRefund(booking.reference, otherAttendee), { code: 'FORBIDDEN' });
    await assert.rejects(bookingService.cancel(booking.reference, otherAttendee), { code: 'FORBIDDEN' });

    const first = await bookingService.cancel(booking.reference, attendee);
    await assert.rejects(bookingService.cancel(booking.reference, attendee), { code: 'INVALID_STATE' });
    assert.equal(repository.getBooking(booking.reference).refundAmountKobo, first.refundAmountKobo);
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
  });

  test(`${repositoryName}: failed refund persistence rolls back refund fields, state and inventory`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'gatherly-refund-rollback-'));
    const repository = createRepository(join(directory, 'test.sqlite'));
    t.after(async () => {
      repository.close?.();
      await rm(directory, { recursive: true, force: true });
    });
    const clock = new TestClock();
    const { attendee, event, tier, booking, bookingService } = await makePaidBooking(
      repository, clock, { suffix: `rollback-${repositoryName}` },
    );
    const originalSaveBooking = repository.saveBooking.bind(repository);
    repository.saveBooking = (candidate) => {
      if (candidate.status === 'refunded') throw new Error('injected refund persistence failure');
      return originalSaveBooking(candidate);
    };

    await assert.rejects(
      bookingService.cancel(booking.reference, attendee),
      /injected refund persistence failure/,
    );
    assert.equal(booking.status, 'paid');
    assert.equal(Object.hasOwn(booking, 'refundAmountKobo'), false);
    assert.equal(repository.getBooking(booking.reference).status, 'paid');
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    if (repositoryName === 'in-memory') assert.equal(tier.sold, 1);
  });
}
