import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { createBooking } from '../src/domain/booking.js';
import { addTicketTier, createEvent, publishEvent } from '../src/domain/event.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';
import { BookingService } from '../src/services/booking-service.js';
import { EventService } from '../src/services/event-service.js';

const REPOSITORIES = [
  ['in-memory', () => new InMemoryRepository()],
  ['SQLite', (dbPath) => new SQLiteRepository({ dbPath })],
];

function createUser(repository, role, email) {
  return repository.createUser({
    fullName: `Test ${role}`,
    email,
    passwordHash: 'test-password-hash',
    role,
    organization: role === 'organizer' ? 'Test Events' : undefined,
  });
}

test('ownership behavior and repository mappings are consistent across adapters', async (t) => {
  for (const [name, createRepository] of REPOSITORIES) {
    await t.test(name, async (subtest) => {
      const directory = await mkdtemp(join(tmpdir(), 'ticketing-ownership-'));
      const repository = createRepository(join(directory, 'ownership.sqlite'));
      subtest.after(async () => {
        repository.close?.();
        await rm(directory, { recursive: true, force: true });
      });

      const organizer = createUser(repository, 'organizer', 'owner@example.com');
      const otherOrganizer = createUser(repository, 'organizer', 'other-owner@example.com');
      const attendee = createUser(repository, 'attendee', 'attendee@example.com');
      const otherAttendee = createUser(repository, 'attendee', 'other-attendee@example.com');
      const eventService = new EventService(repository);
      const bookingService = new BookingService(repository);

      const event = await eventService.create({
        title: 'Owned Event',
        city: 'Lagos',
        venue: 'Community Hall',
        date: '2027-01-15T18:00:00.000Z',
        ownerId: otherOrganizer.id,
      }, organizer);
      assert.equal(repository.getEvent(event.id).ownerId, organizer.id);
      await assert.rejects(
        eventService.addTier(event.id, {
          name: 'Forbidden Tier',
          priceKobo: 1000,
          capacity: 2,
        }, otherOrganizer),
        { code: 'FORBIDDEN' },
      );

      const tier = await eventService.addTier(event.id, {
        name: 'General',
        priceKobo: 1000,
        capacity: 5,
      }, organizer);
      await eventService.publish(event.id, organizer);
      await assert.rejects(
        eventService.publish(event.id, otherOrganizer),
        { code: 'FORBIDDEN' },
      );

      const booking = await bookingService.create(event.id, {
        tierId: tier.id,
        quantity: 2,
        attendeeId: otherAttendee.id,
      }, attendee);
      assert.equal(repository.getBooking(booking.reference).attendeeId, attendee.id);
      assert.deepEqual(await bookingService.listByAttendee(attendee), [booking]);
      assert.deepEqual(await bookingService.listByAttendee(otherAttendee), []);
      await assert.rejects(
        bookingService.pay(booking.reference, otherAttendee),
        { code: 'FORBIDDEN' },
      );
      await assert.rejects(
        bookingService.cancel(booking.reference, otherAttendee),
        { code: 'FORBIDDEN' },
      );
      assert.equal(repository.getBooking(booking.reference).status, 'pending');
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 2);

      await bookingService.cancel(booking.reference, attendee);
      assert.equal(repository.getEvent(event.id).tiers[0].sold, 0);
      await assert.rejects(
        bookingService.create(event.id, { tierId: tier.id, quantity: 1 }, organizer),
        { code: 'FORBIDDEN' },
      );
      await assert.rejects(
        eventService.create({
          title: 'Attendee Event',
          city: 'Lagos',
          venue: 'Community Hall',
          date: '2027-01-15',
        }, attendee),
        { code: 'FORBIDDEN' },
      );

      const legacyEvent = createEvent({
        title: 'Legacy Event',
        city: 'Lagos',
        venue: 'Old Hall',
        date: '2027-01-16',
      });
      const legacyTier = createTicketTier({
        name: 'Legacy General',
        priceKobo: 500,
        capacity: 3,
      });
      addTicketTier(legacyEvent, legacyTier);
      publishEvent(legacyEvent);
      repository.addEvent(legacyEvent);
      assert.equal(repository.getEvent(legacyEvent.id).ownerId, null);
      assert.ok(repository.listEvents().some((candidate) => (
        candidate.id === legacyEvent.id
        && candidate.publicationStatus === 'published'
      )));
      await assert.rejects(
        eventService.addTier(legacyEvent.id, {
          name: 'New Tier',
          priceKobo: 500,
          capacity: 1,
        }, organizer),
        { code: 'FORBIDDEN' },
      );

      const legacyBooking = repository.transaction(() => {
        const created = createBooking({
          event: legacyEvent,
          tier: legacyTier,
          quantity: 1,
          referenceGenerator: () => `legacy-${name}`,
          referenceLookup: repository.getBookingReferenceLookup(),
          reserveInventory: (targetEvent, targetTier, quantity) => (
            repository.reserveInventory(targetEvent, targetTier, quantity)
          ),
          releaseInventory: (targetEvent, targetTier, quantity) => (
            repository.releaseInventory(targetEvent, targetTier, quantity)
          ),
        });
        repository.saveEvent(legacyEvent);
        return created;
      });
      assert.equal(repository.getBooking(legacyBooking.reference).attendeeId, null);
      assert.deepEqual(
        (await bookingService.listByAttendee(attendee)).map(({ reference }) => reference),
        [booking.reference],
      );
      await assert.rejects(
        bookingService.pay(legacyBooking.reference, attendee),
        { code: 'FORBIDDEN' },
      );
      await assert.rejects(
        bookingService.cancel(legacyBooking.reference, attendee),
        { code: 'FORBIDDEN' },
      );
    });
  }
});
