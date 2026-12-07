import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKOUT_DURATION_MS,
  MOCK_PAYMENT_CARDS,
  ApiError,
  createBooking,
  expireBooking,
  getEvent,
  payBooking,
} from '../js/api.js';

test('mock booking reserves inventory and expiry releases the hold exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });

  const before = await getEvent('evt-abuja-street-food');
  const tier = before.tiers.find((candidate) => candidate.id === 'food-general');
  const booking = await createBooking({
    eventId: before.id,
    selection: { 'food-general': 2, 'food-vip': 1 },
  });

  assert.equal(booking.status, 'pending');
  assert.equal(booking.eventTitle, before.title);
  assert.equal(booking.totalQuantity, 3);
  assert.equal(booking.totalPriceKobo, 2 * 200000 + 750000);
  assert.equal(booking.expiresAt - booking.createdAt, CHECKOUT_DURATION_MS);
  assert.equal(Object.hasOwn(booking, 'cardNumber'), false);

  const reserved = await getEvent(before.id);
  assert.equal(reserved.tiers.find((candidate) => candidate.id === tier.id).sold, tier.sold + 2);

  t.mock.timers.tick(CHECKOUT_DURATION_MS);
  assert.equal((await expireBooking(booking.reference)).status, 'expired');
  assert.equal((await expireBooking(booking.reference)).status, 'expired');

  const released = await getEvent(before.id);
  assert.equal(released.tiers.find((candidate) => candidate.id === tier.id).sold, tier.sold);
  await assert.rejects(
    payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success }),
    (error) => error instanceof ApiError && error.code === 'CHECKOUT_EXPIRED',
  );
});

test('mock payment success confirms a pending booking', async () => {
  const booking = await createBooking({
    eventId: 'evt-online-career',
    selection: { 'career-free': 1 },
  });

  const paid = await payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success });

  assert.equal(paid.status, 'paid');
  assert.equal(paid.reference, booking.reference);
  assert.equal(Object.hasOwn(paid, 'cardNumber'), false);
});

test('declined mock payment keeps the checkout pending and permits retry', async () => {
  const booking = await createBooking({
    eventId: 'evt-afrobeats-rooftop',
    selection: { 'afro-general': 1 },
  });

  await assert.rejects(
    payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.decline }),
    (error) => error instanceof ApiError && error.code === 'PAYMENT_DECLINED',
  );

  const afterDecline = await getEvent(booking.eventId);
  assert.equal(afterDecline.tiers.find((tier) => tier.id === 'afro-general').sold, 11);

  const paid = await payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success });
  assert.equal(paid.status, 'paid');
});

test('unavailable sold-out tiers cannot create a mock booking', async () => {
  const event = await getEvent('evt-afrobeats-rooftop');
  const tier = event.tiers.find((candidate) => candidate.id === 'afro-sold');

  await assert.rejects(
    createBooking({ eventId: event.id, selection: { 'afro-sold': 1 } }),
    (error) => error instanceof ApiError && error.code === 'SOLD_OUT',
  );

  const unchanged = await getEvent(event.id);
  assert.equal(unchanged.tiers.find((candidate) => candidate.id === tier.id).sold, tier.sold);
});
