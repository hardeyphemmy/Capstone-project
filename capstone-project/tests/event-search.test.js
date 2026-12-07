import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addTicketTier,
  createEvent,
  publishEvent,
  unpublishEvent,
} from '../src/domain/event.js';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/event-search.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';

function makeEvent({
  title = 'Lagos Jazz Night',
  city = 'Lagos',
  venue = 'Harbour Hall',
  date = '2027-01-15T18:00:00.000Z',
  summary = 'Live music and good company',
  category = 'Music',
  organizer = { name: 'Sound House' },
  publicationStatus = 'published',
  tiers = [],
} = {}) {
  const event = createEvent({ title, city, venue, date });
  event.summary = summary;
  event.category = category;
  event.organizer = organizer;
  for (const tierOptions of tiers) {
    const tier = createTicketTier({
      name: tierOptions.name ?? 'General',
      priceKobo: tierOptions.priceKobo,
      capacity: tierOptions.capacity,
    });
    tier.sold = tierOptions.sold ?? 0;
    addTicketTier(event, tier);
  }
  if (publicationStatus === 'published') publishEvent(event);
  return event;
}

test('text search is case-insensitive, matches across fields, and requires every term', () => {
  const events = [
    makeEvent(),
    makeEvent({
      title: 'Abuja Design Workshop',
      city: 'Abuja',
      venue: 'Design Studio',
      summary: 'A practical design class',
      category: 'Education',
      organizer: { name: 'Creative Lab' },
    }),
  ];

  assert.deepEqual(searchEvents(events, { text: 'JAZZ LAGOS' }), [events[0]]);
  assert.deepEqual(searchEvents(events, { q: 'sound music' }), [events[0]]);
  assert.deepEqual(searchEvents(events, { text: 'jazz missing' }), []);
});

test('text search safely handles optional event fields', () => {
  const event = makeEvent({ organizer: null, summary: null, category: null });
  assert.deepEqual(searchEvents([event], { text: 'harbour' }), [event]);
  assert.deepEqual(searchEvents([event], {}), [event]);
  assert.deepEqual(searchEvents([event]), [event]);
});

test('ticket tiers can be added with zero sales and duplicate IDs are rejected without mutation', () => {
  const event = makeEvent({ publicationStatus: 'draft' });
  const tier = createTicketTier({ name: 'General', priceKobo: 0, capacity: 4 });

  assert.strictEqual(addTicketTier(event, tier), event);
  assert.equal(event.tiers[0].sold, 0);
  assert.throws(() => addTicketTier(event, tier), { code: 'DUPLICATE_TIER' });
  assert.deepEqual(event.tiers, [tier]);
});

test('city filtering matches a city without regard to case or surrounding spaces', () => {
  const lagos = makeEvent();
  const abuja = makeEvent({ city: 'Abuja' });
  assert.deepEqual(searchEvents([lagos, abuja], { city: ' lagos ' }), [lagos]);
});

test('date range includes its start and excludes its end', () => {
  const before = makeEvent({ date: '2027-01-14T23:59:59.999Z' });
  const atStart = makeEvent({ date: '2027-01-15T00:00:00.000Z' });
  const beforeEnd = makeEvent({ date: '2027-01-16T23:59:59.999Z' });
  const atEnd = makeEvent({ date: '2027-01-17T00:00:00.000Z' });

  assert.deepEqual(
    searchEvents([before, atStart, beforeEnd, atEnd], {
      from: '2027-01-15',
      to: '2027-01-17',
    }),
    [atStart, beforeEnd],
  );
});

test('price range uses inclusive integer-kobo bounds and available tiers only', () => {
  const atMinimum = makeEvent({ tiers: [{ priceKobo: 100, capacity: 2 }] });
  const multiTier = makeEvent({
    tiers: [
      { priceKobo: 100, capacity: 1, sold: 1 },
      { priceKobo: 200, capacity: 3 },
    ],
  });
  const atMaximum = makeEvent({ tiers: [{ priceKobo: 300, capacity: 1 }] });
  const soldOut = makeEvent({ tiers: [{ priceKobo: 200, capacity: 1, sold: 1 }] });

  assert.deepEqual(
    searchEvents([atMinimum, multiTier, atMaximum, soldOut], {
      minPriceKobo: 100,
      maxPriceKobo: 300,
    }),
    [atMinimum, multiTier, atMaximum],
  );
  assert.deepEqual(
    searchEvents([multiTier], { minPriceKobo: 190, maxPriceKobo: 210 }),
    [multiTier],
  );
});

test('price filtering rejects malformed tier collections but accepts missing tier collections', () => {
  const event = makeEvent();
  const malformedEvents = [
    { ...event, tiers: null },
    { ...event, tiers: undefined },
    { ...event, tiers: {} },
  ];

  for (const malformed of malformedEvents) {
    assert.throws(
      () => filterEvents([malformed], { minPriceKobo: 0 }),
      { code: 'VALIDATION' },
    );
  }

  const { tiers, ...withoutTiers } = event;
  assert.deepEqual(filterEvents([withoutTiers], { minPriceKobo: 0 }), []);
});

test('date and price criteria reject invalid ranges and non-integer kobo', () => {
  const event = makeEvent();
  assert.throws(() => filterEvents([event], { from: '2027-02-31' }), { code: 'VALIDATION' });
  assert.throws(() => filterEvents([event], { from: '2027-01-17', to: '2027-01-15' }), {
    code: 'VALIDATION',
  });
  assert.throws(() => filterEvents([event], { minPriceKobo: 1.5 }), { code: 'VALIDATION' });
  assert.throws(() => filterEvents([event], { minPriceKobo: 500, maxPriceKobo: 400 }), {
    code: 'VALIDATION',
  });
});

test('date sorting orders earliest first and price sorting uses cheapest available tier', () => {
  const later = makeEvent({
    date: '2027-01-16',
    tiers: [{ priceKobo: 100, capacity: 1 }],
  });
  const earlier = makeEvent({
    date: '2027-01-15',
    tiers: [
      { priceKobo: 50, capacity: 1, sold: 1 },
      { priceKobo: 300, capacity: 2 },
    ],
  });
  const soldOut = makeEvent({
    date: '2027-01-14',
    tiers: [{ priceKobo: 1, capacity: 1, sold: 1 }],
  });

  assert.deepEqual(sortEvents([later, earlier, soldOut], 'date'), [soldOut, earlier, later]);
  assert.deepEqual(sortEvents([later, earlier, soldOut], 'price'), [later, earlier, soldOut]);
  assert.deepEqual(sortEvents([later, earlier, soldOut], 'price-desc'), [earlier, later, soldOut]);
});

test('availability sorting uses all remaining tickets, most available first', () => {
  const manyLeft = makeEvent({
    tiers: [
      { priceKobo: 100, capacity: 8, sold: 1 },
      { priceKobo: 200, capacity: 4, sold: 1 },
    ],
  });
  const fewLeft = makeEvent({ tiers: [{ priceKobo: 100, capacity: 10, sold: 8 }] });
  const soldOut = makeEvent({ tiers: [{ priceKobo: 100, capacity: 1, sold: 1 }] });

  assert.deepEqual(sortEvents([fewLeft, soldOut, manyLeft], 'availability'), [manyLeft, fewLeft, soldOut]);
});

test('availability sorting preserves exact totals above Number.MAX_SAFE_INTEGER', () => {
  const maxCapacity = Number.MAX_SAFE_INTEGER;
  const fewer = makeEvent({
    tiers: [
      { priceKobo: 100, capacity: maxCapacity },
      { priceKobo: 100, capacity: 1 },
    ],
  });
  const more = makeEvent({
    tiers: [
      { priceKobo: 100, capacity: maxCapacity },
      { priceKobo: 100, capacity: 2 },
    ],
  });

  assert.deepEqual(sortEvents([fewer, more], 'availability'), [more, fewer]);
});

test('merge sorting is stable when date, price or availability values are equal', () => {
  const first = makeEvent({ title: 'First', tiers: [{ priceKobo: 100, capacity: 3, sold: 1 }] });
  const second = makeEvent({ title: 'Second', tiers: [{ priceKobo: 100, capacity: 3, sold: 1 }] });
  const third = makeEvent({ title: 'Third', tiers: [{ priceKobo: 100, capacity: 3, sold: 1 }] });
  const input = [first, second, third];

  for (const key of ['date', 'price', 'price-asc', 'price-desc', 'availability']) {
    assert.deepEqual(sortEvents(input, key), input);
  }
});

test('sorting handles empty, single-item and already-sorted arrays without mutation', () => {
  const first = makeEvent({ date: '2027-01-15' });
  const second = makeEvent({ date: '2027-01-16' });
  const sorted = [first, second];

  assert.deepEqual(sortEvents([], 'date'), []);
  assert.deepEqual(sortEvents([first], 'date'), [first]);
  assert.deepEqual(sortEvents(sorted, 'date'), sorted);
  assert.deepEqual(sorted, [first, second]);
  assert.throws(() => sortEvents(sorted, 'unknown'), { code: 'VALIDATION' });
  assert.throws(() => sortEvents(sorted, 'constructor'), { code: 'VALIDATION' });
});

test('searching and sorting do not mutate the input array or event/tier objects', () => {
  const events = [
    makeEvent({ date: '2027-01-16', tiers: [{ priceKobo: 300, capacity: 4, sold: 1 }] }),
    makeEvent({ date: '2027-01-15', tiers: [{ priceKobo: 200, capacity: 2 }] }),
  ];
  const snapshot = structuredClone(events);
  const originalOrder = [...events];

  const found = searchEvents(events, { city: 'Lagos', minPriceKobo: 200 });
  const sorted = sortEvents(events, 'availability');

  assert.equal(found.length, 2);
  assert.deepEqual(sorted, [events[0], events[1]]);
  assert.deepEqual(events, snapshot);
  assert.deepEqual(events, originalOrder);
  assert.strictEqual(found[0], events[0]);
});

test('publishing and unpublishing control attendee search visibility', () => {
  const event = makeEvent({ publicationStatus: 'draft' });
  assert.equal(event.publicationStatus, 'draft');
  assert.deepEqual(searchEvents([event]), []);
  assert.strictEqual(publishEvent(event), event);
  assert.equal(event.publicationStatus, 'published');
  assert.deepEqual(searchEvents([event]), [event]);

  assert.throws(() => publishEvent(event), { code: 'INVALID_STATE' });
  assert.strictEqual(unpublishEvent(event), event);
  assert.equal(event.publicationStatus, 'unpublished');
  assert.deepEqual(searchEvents([event]), []);
  assert.throws(() => unpublishEvent(event), { code: 'INVALID_STATE' });
  assert.strictEqual(publishEvent(event), event);
});

test('attendee search excludes events without an explicit published status', () => {
  const legacyPublished = makeEvent();
  const { publicationStatus, ...legacyEvent } = legacyPublished;
  const draft = makeEvent({ publicationStatus: 'draft' });

  assert.equal(publicationStatus, 'published');
  assert.deepEqual(searchEvents([legacyEvent, draft, legacyPublished]), [legacyPublished]);
});
