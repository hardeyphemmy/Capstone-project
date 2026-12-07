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

test('concurrent mock bookings cannot sell more than the last available ticket', async () => {
  const event = await getEvent('evt-founders-breakfast');
  const tier = event.tiers[0];
  const ticketsLeft = tier.capacity - tier.sold;
  assert.ok(ticketsLeft >= 4, 'fixture needs at least four tickets before the concurrency attempt');

  await createBooking({
    eventId: event.id,
    selection: { [tier.id]: ticketsLeft - 1 },
  });
  const beforeAttempts = await getEvent(event.id);
  const soldBeforeAttempts = beforeAttempts.tiers[0].sold;
  assert.equal(beforeAttempts.tiers[0].capacity - soldBeforeAttempts, 1);

  const attempts = await Promise.allSettled(
    Array.from({ length: 3 }, () => createBooking({
      eventId: event.id,
      selection: { [tier.id]: 1 },
    })),
  );
  const successful = attempts.filter((result) => result.status === 'fulfilled');
  const rejected = attempts.filter((result) => result.status === 'rejected');

  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 2);
  assert.ok(rejected.every((result) => result.reason instanceof ApiError && result.reason.code === 'SOLD_OUT'));

  const afterAttempts = await getEvent(event.id);
  const finalTier = afterAttempts.tiers[0];
  assert.equal(finalTier.sold, soldBeforeAttempts + 1);
  assert.equal(finalTier.sold, finalTier.capacity);
  assert.ok(finalTier.sold <= finalTier.capacity);
});

test('paid mock bookings cannot expire or release reserved inventory', async () => {
  const event = await getEvent('evt-online-career');
  const originalSold = event.tiers[0].sold;
  const booking = await createBooking({
    eventId: event.id,
    selection: { 'career-free': 1 },
  });
  const paid = await payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success });

  assert.equal(paid.status, 'paid');
  await assert.rejects(
    expireBooking(booking.reference),
    (error) => error instanceof ApiError && error.code === 'INVALID_STATE',
  );
  await assert.rejects(
    payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success }),
    (error) => error instanceof ApiError && error.code === 'INVALID_STATE',
  );

  const after = await getEvent(event.id);
  assert.equal(after.tiers[0].sold, originalSold + 1);
});

test('paying an already-paid mock booking again leaves inventory unchanged', async () => {
  const event = await getEvent('evt-tech-abuja');
  const originalSold = event.tiers[0].sold;
  const booking = await createBooking({
    eventId: event.id,
    selection: { 'tech-abuja-general': 1 },
  });
  const paid = await payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success });
  assert.equal(paid.status, 'paid');

  const soldAfterFirstPayment = (await getEvent(event.id)).tiers[0].sold;
  assert.equal(soldAfterFirstPayment, originalSold + 1);
  await assert.rejects(
    payBooking(booking.reference, { cardNumber: MOCK_PAYMENT_CARDS.success }),
    (error) => error instanceof ApiError && error.code === 'INVALID_STATE',
  );

  const after = await getEvent(event.id);
  assert.equal(after.tiers[0].sold, soldAfterFirstPayment);
});

test('a later unavailable tier does not partially reserve earlier tiers', async () => {
  const event = await getEvent('evt-afrobeats-rooftop');
  const general = event.tiers.find((tier) => tier.id === 'afro-general');
  const soldOut = event.tiers.find((tier) => tier.id === 'afro-sold');

  await assert.rejects(
    createBooking({
      eventId: event.id,
      selection: {
        'afro-general': 1,
        'afro-sold': 1,
      },
    }),
    (error) => error instanceof ApiError && error.code === 'SOLD_OUT',
  );

  const after = await getEvent(event.id);
  assert.equal(after.tiers.find((tier) => tier.id === general.id).sold, general.sold);
  assert.equal(after.tiers.find((tier) => tier.id === soldOut.id).sold, soldOut.sold);
});
