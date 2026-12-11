import { DomainError } from './errors.js';

export const BOOKING_STATES = Object.freeze({
  PENDING: 'pending',
  PAID: 'paid',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
  REFUNDED: 'refunded',
});

export const ALLOWED_BOOKING_TRANSITIONS = Object.freeze({
  [BOOKING_STATES.PENDING]: Object.freeze([
    BOOKING_STATES.PAID,
    BOOKING_STATES.CANCELLED,
    BOOKING_STATES.EXPIRED,
  ]),
  [BOOKING_STATES.PAID]: Object.freeze([BOOKING_STATES.REFUNDED]),
  [BOOKING_STATES.CANCELLED]: Object.freeze([]),
  [BOOKING_STATES.EXPIRED]: Object.freeze([]),
  [BOOKING_STATES.REFUNDED]: Object.freeze([]),
});

const VALID_STATES = new Set(Object.values(BOOKING_STATES));

export function assertBookingCanTransition(booking, nextState) {
  if (!booking || typeof booking !== 'object' || Array.isArray(booking)) {
    throw new DomainError('INVALID_STATE', 'A valid booking is required for a state transition.');
  }

  const statusDescriptor = Object.getOwnPropertyDescriptor(booking, 'status');
  if (
    !statusDescriptor
    || !Object.hasOwn(statusDescriptor, 'value')
    || !statusDescriptor.writable
    || !VALID_STATES.has(statusDescriptor.value)
  ) {
    throw new DomainError('INVALID_STATE', 'The booking has an invalid or immutable state.');
  }

  if (
    !VALID_STATES.has(nextState)
    || !ALLOWED_BOOKING_TRANSITIONS[statusDescriptor.value].includes(nextState)
  ) {
    throw new DomainError(
      'INVALID_STATE',
      `Booking cannot transition from ${statusDescriptor.value} to ${String(nextState)}.`,
    );
  }
}

export function transitionBooking(booking, nextState) {
  assertBookingCanTransition(booking, nextState);
  booking.status = nextState;
  return booking;
}
