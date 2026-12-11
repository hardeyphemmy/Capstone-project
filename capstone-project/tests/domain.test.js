import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEvent, addTicketTier } from '../src/domain/event.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';
import { createBooking, cancelBooking } from '../src/domain/booking.js';
import { BookingReferenceLookup } from '../src/domain/booking-reference-lookup.js';
import { WaitlistQueue } from '../src/domain/waitlist-queue.js';

function setup({ capacity = 3, priceKobo = 1250 } = {}) {
  const event = createEvent({
    title: 'Build 1 Demo',
    city: 'Lagos',
    venue: 'Community Hall',
    date: '2027-01-15T18:00:00.000Z',
  });
  const tier = createTicketTier({ name: 'General', priceKobo, capacity });
  addTicketTier(event, tier);
  return { event, tier, lookup: new BookingReferenceLookup() };
}

function assertDomainCode(operation, code) {
  assert.throws(operation, (error) => error.code === code);
}

test('event and ticket tier factories validate required fields and sensible values', () => {
  assert.throws(() => createEvent({ title: '', city: 'Lagos', venue: 'Hall', date: '2027-01-15' }), {
    code: 'VALIDATION',
  });
  assert.throws(() => createTicketTier({ name: 'General', priceKobo: 12.5, capacity: 4 }), {
    code: 'VALIDATION',
  });
  assert.throws(() => createTicketTier({ name: 'General', priceKobo: 0, capacity: 0 }), {
    code: 'VALIDATION',
  });

  const event = createEvent({
    title: 'Meetup',
    city: 'Lagos',
    venue: 'Hall',
    date: '2027-01-15',
  });
  const tier = createTicketTier({ name: 'Free', priceKobo: 0, capacity: 1 });
  assert.notEqual(event.id, tier.id);
  assert.equal(tier.sold, 0);
});

test('event dates accept valid calendar dates, timestamps and leap days', () => {
  const validDates = [
    '2027-01-15',
    '2027-01-15T18:00:00.000Z',
    '2027-01-15T18:00:00.123456Z',
    '2027-01-15T18:00:00+03:30',
    '2024-02-29',
  ];

  for (const date of validDates) {
    assert.equal(createEvent({ title: 'Meetup', city: 'Lagos', venue: 'Hall', date }).date, date);
  }
});

test('event dates reject impossible calendar days and non-leap-year February 29', () => {
  for (const date of ['2027-02-31', '2027-04-31', '2023-02-29']) {
    assert.throws(
      () => createEvent({ title: 'Meetup', city: 'Lagos', venue: 'Hall', date }),
      { code: 'VALIDATION' },
    );
  }
});

test('event dates reject invalid formats and timezone offsets', () => {
  for (const date of [
    '2027/01/15',
    '15-01-2027',
    'not-a-date',
    '2027-01-15T18:00:00',
    '2027-01-15T18:00:00.123456',
    '2027-01-15T18:00:00+24:00',
    '2027-01-15T18:00:00+14:60',
    '2027-01-15T18:00:00-01:99',
  ]) {
    assert.throws(
      () => createEvent({ title: 'Meetup', city: 'Lagos', venue: 'Hall', date }),
      { code: 'VALIDATION' },
    );
  }
});

test('valid booking is pending, priced in integer kobo, and reserves inventory', () => {
  const { event, tier, lookup } = setup();
  const booking = createBooking({
    event,
    tier,
    quantity: 2,
    referenceLookup: lookup,
    referenceGenerator: () => 'BK-VALID-1',
  });

  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.unitPriceKobo, 1250);
  assert.equal(booking.totalPriceKobo, 2500);
  assert.ok(Number.isSafeInteger(booking.totalPriceKobo));
  assert.equal(tier.sold, 2);
  assert.equal(lookup.get('BK-VALID-1'), booking);
});

test('capacity can be filled exactly and further booking is refused', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  createBooking({ event, tier, quantity: 2, referenceLookup: lookup });
  assert.equal(tier.sold, tier.capacity);
  assertDomainCode(
    () => createBooking({ event, tier, quantity: 1, referenceLookup: lookup }),
    'SOLD_OUT',
  );
});

test('overselling rejection leaves inventory and booking lookup unchanged', () => {
  const { event, tier, lookup } = setup({ capacity: 1 });
  createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const soldBefore = tier.sold;
  const sizeBefore = lookup.size();

  assertDomainCode(
    () => createBooking({ event, tier, quantity: 1, referenceLookup: lookup }),
    'SOLD_OUT',
  );
  assert.equal(tier.sold, soldBefore);
  assert.equal(lookup.size(), sizeBefore);
});

test('zero, negative, fractional and over-limit booking quantities are rejected without mutation', () => {
  const { event, tier, lookup } = setup();
  for (const quantity of [0, -1, 1.5, 11]) {
    assertDomainCode(
      () => createBooking({ event, tier, quantity, referenceLookup: lookup }),
      'VALIDATION',
    );
    assert.equal(tier.sold, 0);
    assert.equal(lookup.size(), 0);
  }
});

test('cancellation releases inventory once and rejects a repeated cancellation', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 2, referenceLookup: lookup });

  assert.equal(cancelBooking(booking, tier).status, 'cancelled');
  assert.equal(tier.sold, 0);
  assertDomainCode(() => cancelBooking(booking, tier), 'INVALID_STATE');
  assert.equal(tier.sold, 0);
});

test('a copied booking cannot release canonical booking inventory', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const copiedBooking = { ...booking };
  const soldBefore = tier.sold;

  assertDomainCode(() => cancelBooking(copiedBooking, tier, lookup), 'BOOKING_NOT_FOUND');
  assert.equal(tier.sold, soldBefore);
  assert.equal(booking.status, 'pending');
  assert.equal(copiedBooking.status, 'pending');
  assert.equal(lookup.get(booking.reference), booking);
});

test('a forged booking cannot release inventory', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const forgedBooking = {
    ...booking,
    id: 'forged-booking',
    status: 'pending',
  };
  const soldBefore = tier.sold;

  assertDomainCode(() => cancelBooking(forgedBooking, tier, lookup), 'BOOKING_NOT_FOUND');
  assert.equal(tier.sold, soldBefore);
  assert.equal(booking.status, 'pending');
  assert.equal(lookup.get(booking.reference), booking);
});

test('a booking cannot release inventory through a mismatched tier', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const otherEvent = createEvent({
    title: 'Other event',
    city: 'Abuja',
    venue: 'Other hall',
    date: '2027-01-16',
  });
  const otherTier = createTicketTier({ name: 'General', priceKobo: 2000, capacity: 2 });
  addTicketTier(otherEvent, otherTier);
  const originalSold = tier.sold;

  assertDomainCode(() => cancelBooking(booking, otherTier, lookup), 'VALIDATION');
  assert.equal(tier.sold, originalSold);
  assert.equal(otherTier.sold, 0);
  assert.equal(booking.status, 'pending');
});

test('failed cancellation leaves booking and inventory state unchanged', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const originalBooking = { ...booking };
  const originalSold = tier.sold;
  const forgedBooking = { ...booking, id: 'not-canonical' };

  assertDomainCode(() => cancelBooking(forgedBooking, tier, lookup), 'BOOKING_NOT_FOUND');
  assert.deepEqual(booking, originalBooking);
  assert.equal(tier.sold, originalSold);
  assert.equal(lookup.get(booking.reference), booking);
});

test('cancellation refuses an unmodifiable booking before releasing inventory', () => {
  const { event, tier, lookup } = setup({ capacity: 2 });
  const booking = createBooking({ event, tier, quantity: 1, referenceLookup: lookup });
  const originalSold = tier.sold;
  Object.freeze(booking);

  assertDomainCode(() => cancelBooking(booking, tier), 'INVALID_STATE');
  assert.equal(booking.status, 'pending');
  assert.equal(tier.sold, originalSold);
});

test('waitlist queue serves entries in FIFO order and tracks size', () => {
  const queue = new WaitlistQueue();
  queue.enqueue('A');
  queue.enqueue('B');
  queue.enqueue('C');

  assert.equal(queue.size(), 3);
  assert.equal(queue.peek(), 'A');
  assert.equal(queue.dequeue(), 'A');
  assert.equal(queue.peek(), 'B');
  assert.equal(queue.dequeue(), 'B');
  assert.equal(queue.dequeue(), 'C');
  assert.equal(queue.size(), 0);
});

test('empty queue peek and dequeue return undefined', () => {
  const queue = new WaitlistQueue();
  assert.equal(queue.peek(), undefined);
  assert.equal(queue.dequeue(), undefined);
  assert.equal(queue.size(), 0);
});

test('booking reference lookup retrieves bookings by reference', () => {
  const { event, tier, lookup } = setup();
  const booking = createBooking({
    event,
    tier,
    quantity: 1,
    referenceLookup: lookup,
    referenceGenerator: () => 'BK-LOOKUP-1',
  });

  assert.equal(lookup.has('BK-LOOKUP-1'), true);
  assert.equal(lookup.get('BK-LOOKUP-1'), booking);
  assert.equal(lookup.get('missing'), undefined);
});

test('booking references are unique and duplicate references do not reserve inventory', () => {
  const { event, tier, lookup } = setup();
  const references = ['BK-UNIQUE-1', 'BK-UNIQUE-2'];
  const referenceGenerator = () => references.shift();
  const first = createBooking({ event, tier, quantity: 1, referenceLookup: lookup, referenceGenerator });
  const second = createBooking({ event, tier, quantity: 1, referenceLookup: lookup, referenceGenerator });
  assert.notEqual(first.reference, second.reference);
  assert.equal(lookup.size(), 2);

  const collisionSetup = setup();
  const sameReference = () => 'BK-DUPLICATE';
  createBooking({
    event: collisionSetup.event,
    tier: collisionSetup.tier,
    quantity: 1,
    referenceLookup: collisionSetup.lookup,
    referenceGenerator: sameReference,
  });
  const soldBefore = collisionSetup.tier.sold;
  assertDomainCode(
    () => createBooking({
      event: collisionSetup.event,
      tier: collisionSetup.tier,
      quantity: 1,
      referenceLookup: collisionSetup.lookup,
      referenceGenerator: sameReference,
    }),
    'DUPLICATE_REFERENCE',
  );
  assert.equal(collisionSetup.tier.sold, soldBefore);
  assert.equal(collisionSetup.lookup.size(), 1);
});
