import { DomainError } from './errors.js';
import { isValidEventDate } from './event.js';

export const FULL_REFUND_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const HALF_REFUND_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export function calculateRefund(totalPriceKobo, eventStartsAt, now) {
  const eventTime = Date.parse(eventStartsAt);
  const currentTime = now instanceof Date ? now.getTime() : now;
  if (
    !Number.isSafeInteger(totalPriceKobo)
    || totalPriceKobo < 0
    || !isValidEventDate(eventStartsAt)
    || !Number.isFinite(eventTime)
    || !Number.isFinite(currentTime)
  ) {
    throw new DomainError('VALIDATION', 'A valid booking total, event time and current time are required.');
  }

  const remainingTime = eventTime - currentTime;
  if (remainingTime >= FULL_REFUND_WINDOW_MS) {
    return { refundAmountKobo: totalPriceKobo, refundPercent: 100 };
  }
  if (remainingTime >= HALF_REFUND_WINDOW_MS) {
    return { refundAmountKobo: Math.floor(totalPriceKobo / 2), refundPercent: 50 };
  }
  return { refundAmountKobo: 0, refundPercent: 0 };
}
