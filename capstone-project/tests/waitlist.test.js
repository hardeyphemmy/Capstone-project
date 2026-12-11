import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { BookingService } from '../src/services/booking-service.js';
import { BOOKING_HOLD_DURATION_MS } from '../src/domain/booking-expiry.js';
import { EventService } from '../src/services/event-service.js';
import { WAITLIST_OFFER_DURATION_MS, WaitlistService } from '../src/services/waitlist-service.js';

const START = Date.parse('2027-01-01T12:00:00.000Z');
const REPOSITORIES = [
  ['in-memory', () => new InMemoryRepository()],
  ['SQLite', (dbPath) => new SQLiteRepository({ dbPath })],
];

class TestClock {
  time = START;
  now() { return this.time; }
  advance(ms) { this.time += ms; }
}

async function fixture(repository, clock, { capacity = 1, suffix = 'waitlist' } = {}) {
  const attendee = (name) => repository.createUser({
    fullName: name,
    email: `${name.toLowerCase().replaceAll(' ', '-')}-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'attendee',
  });
  const organizer = repository.createUser({
    fullName: `Organizer ${suffix}`,
    email: `organizer-${suffix}@example.com`,
    passwordHash: 'test-password-hash',
    role: 'organizer',
    organization: 'Waitlist Tests',
  });
  const eventService = new EventService(repository);
  const event = await eventService.create({
    title: 'Waitlist Test', city: 'Lagos', venue: 'Test Hall',
    date: '2027-02-01T12:00:00.000Z',
  }, organizer);
  const tier = await eventService.addTier(event.id, {
    name: 'General', priceKobo: 2500, capacity,
  }, organizer);
  await eventService.publish(event.id, organizer);
  let reference = 0;
  const referenceGenerator = () => `WL-${suffix}-${++reference}`;
  const bookingService = new BookingService(repository, { clock, referenceGenerator });
  const waitlistService = new WaitlistService(repository, { clock, referenceGenerator, logger: { error() {} } });
  return { attendee, event, tier, bookingService, waitlistService };
}

async function withRepository(t, createRepository, run, { suffix = 'waitlist', capacity = 1 } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'gatherly-waitlist-'));
  const repository = createRepository(join(directory, 'test.sqlite'));
  t.after(async () => {
    repository.close?.();
    await rm(directory, { recursive: true, force: true });
  });
  const clock = new TestClock();
  const context = await fixture(repository, clock, { suffix, capacity });
  await run({ ...context, repository, clock });
}

for (const [name, createRepository] of REPOSITORIES) {
  test(`${name}: waitlist rejects quantities greater than tier capacity`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, waitlistService }) => {
      const waiter = attendee('Oversized Request');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await assert.rejects(
        waitlistService.join(event.id, { tierId, quantity: 2 }, waiter),
        { code: 'VALIDATION', message: 'Waitlist quantity cannot exceed the ticket tier capacity.' },
      );
      assert.deepEqual(repository.listWaitlistEntries(event.id, tierId), []);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);

      const result = await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      assert.equal(result.entry.quantity, 1);
      assert.equal(repository.getWaitlistEntry(result.entry.id).status, 'offered');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-quantity` });
  });

  test(`${name}: listing offers after expiry is read-only; the expiry processor advances them`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const first = attendee('First');
      const second = attendee('Second');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      const booking = await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, first);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, second);
      await bookingService.cancel(booking.reference, holder);
      const [firstOffer] = await waitlistService.listActiveOffers(first);

      clock.advance(WAITLIST_OFFER_DURATION_MS);
      assert.deepEqual(await waitlistService.listActiveOffers(first), []);
      assert.deepEqual(await waitlistService.listActiveOffers(second), []);
      assert.equal(repository.getWaitlistOffer(firstOffer.id).status, 'active');
      assert.equal(repository.getWaitlistEntry(firstOffer.waitlistEntryId).status, 'offered');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);

      assert.equal(await waitlistService.processExpiredOffers(), 1);
      assert.equal(repository.getWaitlistOffer(firstOffer.id).status, 'expired');
      assert.equal((await waitlistService.listActiveOffers(second)).length, 1);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-list-readonly` });
  });

  test(`${name}: FIFO offers skip incompatible quantities and hold inventory`, async (t) => {
    await withRepository(t, createRepository, async (context) => {
      const { attendee, event, tier, bookingService, waitlistService } = context;
      const holder = attendee('Holder');
      const a = attendee('Waiter A');
      const b = attendee('Waiter B');
      const c = attendee('Waiter C');
      const fullTier = await context.repository.getEvent(event.id).tiers[0];
      await bookingService.create(event.id, { tierId: fullTier.id, quantity: 4 }, holder);
      const general = context.repository.getEvent(event.id).tiers[0];

      const entryA = await waitlistService.join(event.id, { tierId: general.id, quantity: 3 }, a);
      const entryB = await waitlistService.join(event.id, { tierId: general.id, quantity: 2 }, b);
      const entryC = await waitlistService.join(event.id, { tierId: general.id, quantity: 1 }, c);
      assert.deepEqual([entryA.entry.position, entryB.entry.position, entryC.entry.position], [1, 2, 3]);
      const holderBooking = context.repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);

      const offersA = await waitlistService.listActiveOffers(a);
      const offersB = await waitlistService.listActiveOffers(b);
      const offersC = await waitlistService.listActiveOffers(c);
      assert.equal(offersA.length, 1);
      assert.equal(offersA[0].quantity, 3);
      assert.equal(offersB.length, 0);
      assert.equal(offersC.length, 1);
      assert.equal(context.repository.getEvent(event.id).tiers[0].sold, 4);
      await assert.rejects(
        bookingService.create(event.id, { tierId: general.id, quantity: 1 }, holder),
        { code: 'SOLD_OUT' },
      );
    }, { suffix: `${name}-fifo`, capacity: 4 });
  });

  test(`${name}: duplicate active entries are rejected and offer acceptance transfers the hold`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const waiter = attendee('Waiter');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      const joined = await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      await assert.rejects(
        waitlistService.join(event.id, { tierId, quantity: 1 }, waiter),
        { code: 'DUPLICATE_WAITLIST_ENTRY' },
      );
      const holderBooking = repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);

      const [offer] = await waitlistService.listActiveOffers(waiter);
      assert.equal(Date.parse(offer.expiresAt) - Date.parse(offer.offeredAt), WAITLIST_OFFER_DURATION_MS);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
      const accepted = await waitlistService.accept(offer.id, waiter);
      assert.equal(accepted.status, 'pending');
      assert.equal(accepted.attendeeId, waiter.id);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
      assert.equal(repository.getWaitlistOffer(offer.id).status, 'accepted');
      assert.equal(repository.getWaitlistEntry(joined.entry.id).status, 'fulfilled');
      await assert.rejects(waitlistService.accept(offer.id, waiter), { code: 'INVALID_STATE' });
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
      assert.equal(clock.now(), START);
    }, { suffix: `${name}-accept` });
  });

  test(`${name}: acceptance at the deadline expires the offer and advances to the next attendee`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const first = attendee('First');
      const second = attendee('Second');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, first);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, second);
      const holderBooking = repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);
      const [firstOffer] = await waitlistService.listActiveOffers(first);

      clock.advance(WAITLIST_OFFER_DURATION_MS - 1);
      clock.advance(1);
      await assert.rejects(waitlistService.accept(firstOffer.id, first), { code: 'INVALID_STATE' });
      assert.equal(repository.getWaitlistOffer(firstOffer.id).status, 'active');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
      assert.equal(await waitlistService.processExpiredOffers(), 1);
      const [nextOffer] = await waitlistService.listActiveOffers(second);
      assert.ok(nextOffer);
      assert.equal(repository.getWaitlistOffer(firstOffer.id).status, 'expired');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-deadline` });
  });

  test(`${name}: expiry worker advances offers after the deadline`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const first = attendee('First');
      const second = attendee('Second');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, first);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, second);
      const holderBooking = repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);
      const [firstOffer] = await waitlistService.listActiveOffers(first);
      clock.advance(WAITLIST_OFFER_DURATION_MS + 1);
      assert.equal(await waitlistService.processExpiredOffers(), 1);
      assert.equal(repository.getWaitlistOffer(firstOffer.id).status, 'expired');
      assert.equal((await waitlistService.listActiveOffers(second)).length, 1);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-after-deadline` });
  });

  test(`${name}: failed offer expiry rolls back its inventory release and remains retryable`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const waiter = attendee('Waiter');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      const heldBooking = await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      await bookingService.cancel(heldBooking.reference, holder);
      const [offer] = await waitlistService.listActiveOffers(waiter);
      clock.advance(WAITLIST_OFFER_DURATION_MS);
      const originalSaveOffer = repository.saveWaitlistOffer.bind(repository);
      let failOnce = true;
      repository.saveWaitlistOffer = (candidate) => {
        if (failOnce && candidate.status === 'expired') {
          failOnce = false;
          throw new Error('injected failure after offer inventory release');
        }
        return originalSaveOffer(candidate);
      };
      const failures = [];
      waitlistService.logger = { error: (...values) => failures.push(values) };

      assert.equal(await waitlistService.processExpiredOffers(), 0);
      assert.equal(failures.length, 1);
      assert.equal(repository.getWaitlistOffer(offer.id).status, 'active');
      assert.equal(repository.getWaitlistEntry(offer.waitlistEntryId).status, 'offered');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);

      assert.equal(await waitlistService.processExpiredOffers(), 1);
      assert.equal(repository.getWaitlistOffer(offer.id).status, 'expired');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
    }, { suffix: `${name}-expiry-rollback` });
  });

  test(`${name}: failed acceptance rolls back booking and offer state`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const waiter = attendee('Waiter');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      const holderBooking = repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);
      const [offer] = await waitlistService.listActiveOffers(waiter);
      const originalSaveEntry = repository.saveWaitlistEntry.bind(repository);
      repository.saveWaitlistEntry = (entry) => {
        if (entry.status === 'fulfilled') throw new Error('injected waitlist acceptance failure');
        return originalSaveEntry(entry);
      };
      await assert.rejects(waitlistService.accept(offer.id, waiter), /injected waitlist acceptance failure/);
      assert.equal(repository.getWaitlistOffer(offer.id).status, 'active');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
      assert.equal(repository.listBookingsByAttendee(waiter.id).length, 0);
      assert.equal(repository.listActiveWaitlistOffers(waiter.id, START).length, 1);
    }, { suffix: `${name}-rollback` });
  });

  test(`${name}: backend booking expiry releases inventory into the next waitlist offer`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, clock, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const waiter = attendee('Waiter');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      const heldBooking = await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      clock.advance(BOOKING_HOLD_DURATION_MS);
      assert.equal(await bookingService.expireDueBookings(), 1);
      assert.equal(repository.getBooking(heldBooking.reference).status, 'expired');
      assert.equal((await waitlistService.listActiveOffers(waiter)).length, 1);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-booking-expiry` });
  });

  test(`${name}: competing acceptance requests create one booking and enforce ownership`, async (t) => {
    await withRepository(t, createRepository, async ({ attendee, event, repository, bookingService, waitlistService }) => {
      const holder = attendee('Holder');
      const waiter = attendee('Waiter');
      const other = attendee('Other');
      const tierId = repository.getEvent(event.id).tiers[0].id;
      await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
      await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
      const holderBooking = repository.listBookingsByAttendee(holder.id)[0];
      await bookingService.cancel(holderBooking.reference, holder);
      const [offer] = await waitlistService.listActiveOffers(waiter);
      await assert.rejects(waitlistService.accept(offer.id, other), { code: 'FORBIDDEN' });
      const attempts = await Promise.allSettled([
        waitlistService.accept(offer.id, waiter),
        waitlistService.accept(offer.id, waiter),
      ]);
      assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
      assert.equal(attempts.filter(({ status }) => status === 'rejected').length, 1);
      assert.equal(repository.listBookingsByAttendee(waiter.id).length, 1);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    }, { suffix: `${name}-race` });
  });
}

test('SQLite separate connections cannot concurrently accept the same offer twice', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gatherly-waitlist-workers-'));
  const dbPath = join(directory, 'test.sqlite');
  const repository = new SQLiteRepository({ dbPath });
  t.after(async () => {
    repository.close();
    await rm(directory, { recursive: true, force: true });
  });
  const clock = new TestClock();
  const { attendee, event, bookingService, waitlistService } = await fixture(repository, clock, {
    suffix: 'multi-connection',
  });
  const holder = attendee('Holder');
  const waiter = attendee('Waiter');
  const tierId = repository.getEvent(event.id).tiers[0].id;
  await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
  await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
  const held = repository.listBookingsByAttendee(holder.id)[0];
  await bookingService.cancel(held.reference, holder);
  const [offer] = await waitlistService.listActiveOffers(waiter);

  const attempt = (index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./helpers/waitlist-accept-worker.js', import.meta.url), {
      workerData: {
        dbPath,
        offerId: offer.id,
        user: waiter,
        now: clock.now(),
        reference: `WL-WORKER-${index}`,
      },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Waitlist worker exited with code ${code}.`));
    });
  });
  const results = await Promise.all([attempt(1), attempt(2)]);
  assert.equal(results.filter(({ status }) => status === 'accepted').length, 1);
  assert.equal(results.filter(({ status, code }) => status === 'rejected' && code === 'INVALID_STATE').length, 1);
  assert.equal(repository.listBookingsByAttendee(waiter.id).length, 1);
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
});

test('SQLite persists waitlist positions, offer deadlines, lifecycle, and inventory holds across reopen', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gatherly-waitlist-persist-'));
  const dbPath = join(directory, 'test.sqlite');
  let repository = new SQLiteRepository({ dbPath });
  t.after(async () => {
    repository.close();
    await rm(directory, { recursive: true, force: true });
  });
  const clock = new TestClock();
  const { attendee, event, bookingService, waitlistService } = await fixture(repository, clock, {
    suffix: 'persistent',
  });
  const holder = attendee('Holder');
  const waiter = attendee('Waiter');
  const tierId = repository.getEvent(event.id).tiers[0].id;
  await bookingService.create(event.id, { tierId, quantity: 1 }, holder);
  const entry = await waitlistService.join(event.id, { tierId, quantity: 1 }, waiter);
  const heldBooking = repository.listBookingsByAttendee(holder.id)[0];
  await bookingService.cancel(heldBooking.reference, holder);
  const [offer] = await waitlistService.listActiveOffers(waiter);
  repository.close();

  repository = new SQLiteRepository({ dbPath });
  assert.equal(repository.getWaitlistEntry(entry.entry.id).position, 1);
  assert.equal(repository.getWaitlistOffer(offer.id).expiresAt, offer.expiresAt);
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
  const reopenedService = new WaitlistService(repository, {
    clock,
    referenceGenerator: () => 'WL-PERSIST-ACCEPT',
  });
  const accepted = await reopenedService.accept(offer.id, waiter);
  assert.equal(accepted.status, 'pending');
  assert.equal(repository.getWaitlistOffer(offer.id).status, 'accepted');
  assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
});
