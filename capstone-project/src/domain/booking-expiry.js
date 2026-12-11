import { DomainError } from './errors.js';

export const BOOKING_HOLD_DURATION_MS = 5 * 60 * 1000;

export function clockTime(clock) {
  const value = clock?.now();
  const timestamp = value instanceof Date ? value.getTime() : value;
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new DomainError('VALIDATION', 'The clock must return a valid timestamp.');
  }
  return timestamp;
}

export function createBookingExpiryTimestamps(clock) {
  const createdAt = new Date(clockTime(clock)).toISOString();
  const expiresAt = new Date(Date.parse(createdAt) + BOOKING_HOLD_DURATION_MS).toISOString();
  return { createdAt, expiresAt };
}
