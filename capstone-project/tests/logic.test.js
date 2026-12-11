import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvents } from '../js/data/events.js';
import { filterEvents, criteriaFromParams, criteriaToParams, countActiveFilters } from '../js/lib/filters.js';
import { dateRangeFor, parseDateInput, lagosDate } from '../js/lib/dates.js';
import { formatPrice, formatTotal } from '../js/lib/format.js';
import {
  availability, isTierSoldOut, setQuantity, summarize, maxSelectable, MAX_TICKETS_PER_BOOKING,
} from '../js/lib/booking.js';
import { validateLogin, validateRegister, passwordStrength } from '../js/lib/validation.js';
import { sortEvents } from '../js/lib/sort.js';

// Wednesday 2026-12-09, 10:00 Lagos
const NOW = lagosDate(2026, 11, 9, 10);
const events = buildEvents(NOW);

test('sample events are upcoming and sorted by start time', () => {
  const times = events.map((e) => new Date(e.startsAt).getTime());
  assert.ok(times.every((t) => t > NOW.getTime()));
  assert.deepEqual([...times].sort((a, b) => a - b), times);
});

test('sample events never oversell and use whole-kobo prices', () => {
  for (const event of events) {
    for (const tier of event.tiers) {
      assert.ok(tier.sold <= tier.capacity, `${event.id}/${tier.id}`);
      assert.ok(Number.isInteger(tier.priceKobo) && tier.priceKobo >= 0);
    }
  }
});

test('filtering does not mutate the original list', () => {
  const before = JSON.stringify(events);
  filterEvents(events, { q: 'jazz' }, NOW);
  assert.equal(JSON.stringify(events), before);
});

test('text search matches title, city and organizer, all terms required', () => {
  assert.equal(filterEvents(events, { q: 'jazz' }, NOW).length, 1);
  assert.ok(filterEvents(events, { q: 'abuja' }, NOW).length >= 3);
  assert.ok(filterEvents(events, { q: 'buildhaus' }, NOW).length >= 2);
  assert.equal(filterEvents(events, { q: 'jazz abuja' }, NOW).length, 0);
});

test('category, city and mode filters combine', () => {
  const tech = filterEvents(events, { category: 'Tech' }, NOW);
  assert.ok(tech.every((e) => e.category === 'Tech'));
  const lagosTech = filterEvents(events, { category: 'Tech', city: 'Lagos' }, NOW);
  assert.ok(lagosTech.every((e) => e.city === 'Lagos'));
  const online = filterEvents(events, { mode: 'online' }, NOW);
  assert.ok(online.length >= 2 && online.every((e) => e.city === null));
  assert.equal(filterEvents(events, { mode: 'online', city: 'Lagos' }, NOW).length, 0);
});

test('price filters use the cheapest ticket price and reject invalid ranges', () => {
  const underFiveThousand = filterEvents(events, { maxPrice: '5000' }, NOW);
  assert.ok(underFiveThousand.every((event) => Math.min(...event.tiers.map((tier) => tier.priceKobo)) <= 500000));
  assert.ok(filterEvents(events, { minPrice: '5000', maxPrice: '5000' }, NOW).some((event) => event.id === 'evt-founders-breakfast'));
  assert.equal(filterEvents(events, { maxPrice: '5000' }).some((event) => event.id === 'evt-afrobeats-rooftop'), false);
  assert.equal(filterEvents(events, { maxPrice: '6500' }).some((event) => event.id === 'evt-afrobeats-rooftop'), true);
  assert.deepEqual(filterEvents(events, { minPrice: '6000', maxPrice: '5000' }, NOW), []);
});

test('newest and popularity sorting use publish dates and tickets sold', () => {
  const newest = sortEvents(events, 'newest');
  const popular = sortEvents(events, 'popularity');
  assert.equal(newest[0].id, 'evt-online-career');
  assert.equal(popular[0].id, 'evt-abuja-street-food');
  assert.deepEqual(sortEvents(events, 'date').map((event) => event.id), events.map((event) => event.id));
});

test('date presets: today, next 7 days, and custom ranges', () => {
  assert.equal(filterEvents(events, { date: 'today' }, NOW).length, 0);
  const week = filterEvents(events, { date: 'week' }, NOW);
  assert.ok(week.length > 0);
  assert.ok(week.every((e) => new Date(e.startsAt) < new Date(NOW.getTime() + 8 * 864e5)));
  const day = new Date(events[0].startsAt);
  const iso = new Date(day.getTime() + 36e5).toISOString().slice(0, 10);
  const custom = filterEvents(events, { date: 'custom', from: iso, to: iso }, NOW);
  assert.ok(custom.some((e) => e.id === events[0].id));
});

test('weekend preset is Saturday and Sunday in Lagos', () => {
  const { from, to } = dateRangeFor('weekend', NOW); // Wednesday
  assert.equal(from.toISOString(), lagosDate(2026, 11, 12).toISOString());
  assert.equal(to.toISOString(), lagosDate(2026, 11, 14).toISOString());
});

test('parseDateInput rejects impossible dates', () => {
  assert.equal(parseDateInput('2026-02-31'), null);
  assert.equal(parseDateInput('nonsense'), null);
  assert.ok(parseDateInput('2026-12-09'));
});

test('criteria round-trip through URL params and ignore bad modes', () => {
  const criteria = { q: 'jazz', category: 'Music', city: 'Enugu', mode: 'in-person', date: 'month', from: '', to: '', minPrice: '1000', maxPrice: '5000' };
  assert.deepEqual(criteriaFromParams(criteriaToParams(criteria)), criteria);
  assert.equal(criteriaFromParams(new URLSearchParams('mode=hologram')).mode, 'all');
  assert.equal(criteriaToParams({}).toString(), '');
  // q, category, city, mode and date are active; from/to belong to "date".
  assert.equal(countActiveFilters(criteria), 7);
  assert.equal(countActiveFilters({}), 0);
});

test('money formats from whole kobo', () => {
  assert.equal(formatPrice(0), 'Free');
  assert.match(formatPrice(1500000), /15,000/);
  assert.match(formatTotal(0), /0/);
  assert.throws(() => formatPrice(12.5), TypeError);
  assert.throws(() => formatPrice(-1), TypeError);
});

test('availability reflects sold-out and low stock', () => {
  const pitch = events.find((e) => e.id === 'evt-pitch-night');
  assert.equal(availability(pitch), 'sold-out');
  const founders = events.find((e) => e.id === 'evt-founders-breakfast');
  assert.equal(availability(founders), 'low');
  assert.equal(availability(events.find((e) => e.id === 'evt-abuja-street-food')), 'available');
});

test('quantity selection respects stock, the per-booking cap and never mutates', () => {
  const event = events.find((e) => e.id === 'evt-founders-breakfast');
  const tier = event.tiers[0]; // 4 left
  const start = {};
  const picked = setQuantity(start, tier, 9);
  assert.deepEqual(start, {});
  assert.equal(picked[tier.id], 4);
  assert.equal(setQuantity(picked, tier, 0)[tier.id], undefined);
  assert.equal(setQuantity({}, tier, 2.5)[tier.id], undefined); // fractional rejected
  assert.equal(setQuantity({}, tier, -3)[tier.id], undefined);

  const big = events.find((e) => e.id === 'evt-abuja-street-food');
  const a = big.tiers[0];
  const b = big.tiers[1];
  const sel = setQuantity(setQuantity({}, a, 8), b, 8);
  assert.equal(sel[a.id] + sel[b.id], MAX_TICKETS_PER_BOOKING);
  assert.equal(maxSelectable(a, sel), 8);
});

test('sold-out tiers cannot be selected', () => {
  const afro = events.find((e) => e.id === 'evt-afrobeats-rooftop');
  const sold = afro.tiers.find(isTierSoldOut);
  assert.ok(sold);
  assert.deepEqual(setQuantity({}, sold, 2), {});
});

test('summary totals are integer kobo', () => {
  const afro = events.find((e) => e.id === 'evt-afrobeats-rooftop');
  const gen = afro.tiers[1];
  const vip = afro.tiers[2];
  const s = summarize(afro, { [gen.id]: 2, [vip.id]: 1 });
  assert.equal(s.totalQuantity, 3);
  assert.equal(s.totalKobo, 2 * gen.priceKobo + vip.priceKobo);
  assert.ok(Number.isInteger(s.totalKobo));
});

test('login validation', () => {
  assert.deepEqual(validateLogin({ email: 'a@b.co', password: 'x' }), {});
  assert.ok(validateLogin({ email: 'bad', password: '' }).email);
  assert.ok(validateLogin({ email: 'bad', password: '' }).password);
});

test('password strength responds to length and character variety', () => {
  assert.deepEqual(passwordStrength(''), { score: 0, label: 'Enter a password' });
  assert.equal(passwordStrength('abc12345').label, 'Fair');
  assert.equal(passwordStrength('LongPass123!').label, 'Strong');
});

test('register validation is role-aware', () => {
  const ok = {
    role: 'attendee', fullName: 'Ada Obi', email: 'ada@example.com',
    password: 'abcdefg1', confirmPassword: 'abcdefg1', terms: true,
  };
  assert.deepEqual(validateRegister(ok), {});
  assert.ok(validateRegister({ ...ok, role: 'admin' }).role);
  assert.ok(validateRegister({ ...ok, password: 'short1', confirmPassword: 'short1' }).password);
  assert.ok(validateRegister({ ...ok, password: 'allletters', confirmPassword: 'allletters' }).password);
  assert.ok(validateRegister({ ...ok, confirmPassword: 'different1' }).confirmPassword);
  assert.ok(validateRegister({ ...ok, terms: false }).terms);
  assert.ok(validateRegister({ ...ok, role: 'organizer' }).organization);
  assert.deepEqual(validateRegister({ ...ok, role: 'organizer', organization: 'Acme' }), {});
  assert.deepEqual(validateRegister({ ...ok, role: 'staff' }), {});
});
