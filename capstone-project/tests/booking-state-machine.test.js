import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ALLOWED_BOOKING_TRANSITIONS,
  BOOKING_STATES,
  transitionBooking,
} from '../src/domain/booking-state-machine.js';

test('exports the booking states and explicit allowed transitions', () => {
  assert.deepEqual(Object.values(BOOKING_STATES), ['pending', 'paid', 'cancelled', 'expired', 'refunded']);
  assert.deepEqual(ALLOWED_BOOKING_TRANSITIONS, {
    pending: ['paid', 'cancelled', 'expired'],
    paid: ['refunded'],
    cancelled: [],
    expired: [],
    refunded: [],
  });
});

test('allows every supported transition from pending', () => {
  for (const nextState of ['paid', 'cancelled', 'expired']) {
    const booking = { id: 'booking-1', status: 'pending' };
    assert.strictEqual(transitionBooking(booking, nextState), booking);
    assert.equal(booking.status, nextState);
  }
});

test('rejects paying a cancelled or expired booking without mutation', () => {
  for (const status of ['cancelled', 'expired', 'refunded']) {
    const booking = { id: 'booking-1', status, reference: 'BK-1' };
    const before = structuredClone(booking);

    assert.throws(() => transitionBooking(booking, 'paid'), { code: 'INVALID_STATE' });
    assert.deepEqual(booking, before);
  }
});

test('rejects repeated cancellation and all transitions out of terminal states', () => {
  const cancelledBooking = { id: 'booking-1', status: 'pending' };
  transitionBooking(cancelledBooking, 'cancelled');
  const cancelledSnapshot = structuredClone(cancelledBooking);
  assert.throws(() => transitionBooking(cancelledBooking, 'cancelled'), { code: 'INVALID_STATE' });
  assert.deepEqual(cancelledBooking, cancelledSnapshot);

  for (const status of ['cancelled', 'expired']) {
    for (const nextState of Object.values(BOOKING_STATES)) {
      const booking = { id: 'booking-2', status };
      const before = structuredClone(booking);
      assert.throws(() => transitionBooking(booking, nextState), { code: 'INVALID_STATE' });
      assert.deepEqual(booking, before);
    }
  }
});

test('paid bookings can only transition to refunded', () => {
  const booking = { id: 'booking-1', status: 'paid' };
  assert.throws(() => transitionBooking(booking, 'cancelled'), { code: 'INVALID_STATE' });
  assert.deepEqual(booking, { id: 'booking-1', status: 'paid' });
  assert.strictEqual(transitionBooking(booking, 'refunded'), booking);
  assert.equal(booking.status, 'refunded');
});

test('rejects invalid booking states, destinations and booking values without mutation', () => {
  const invalidBookings = [
    { id: 'booking-1', status: 'refunded' },
    { id: 'booking-2' },
    null,
  ];

  for (const booking of invalidBookings) {
    const before = booking && structuredClone(booking);
    assert.throws(() => transitionBooking(booking, 'paid'), { code: 'INVALID_STATE' });
    if (booking) assert.deepEqual(booking, before);
  }

  const booking = { id: 'booking-3', status: 'pending' };
  assert.throws(() => transitionBooking(booking, 'refunded'), { code: 'INVALID_STATE' });
  assert.deepEqual(booking, { id: 'booking-3', status: 'pending' });
});
