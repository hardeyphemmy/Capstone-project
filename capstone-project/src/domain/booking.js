import { randomUUID } from 'node:crypto';
import { DomainError } from './errors.js';
import { assertBookingCanTransition, transitionBooking } from './booking-state-machine.js';
import { availableTickets, releaseTickets, reserveTickets } from './inventory.js';
import { assertTicketTier } from './ticket-tier.js';

export const MAX_TICKETS_PER_BOOKING = 10;
const bookingLookups = new WeakMap();

function assertQuantity(quantity) {
  if (
    !Number.isSafeInteger(quantity)
    || quantity < 1
    || quantity > MAX_TICKETS_PER_BOOKING
  ) {
    throw new DomainError(
      'VALIDATION',
      `Booking quantity must be a whole number from 1 to ${MAX_TICKETS_PER_BOOKING}.`,
    );
  }
}

export function createBooking({
  event,
  tier,
  quantity,
  attendeeId = null,
  referenceLookup,
  referenceGenerator = randomUUID,
  reserveInventory = (_event, targetTier, amount) => reserveTickets(targetTier, amount),
  releaseInventory = (_event, targetTier, amount) => releaseTickets(targetTier, amount),
} = {}) {
  if (
    !event
    || typeof event.id !== 'string'
    || !Array.isArray(event.tiers)
    || !event.tiers.includes(tier)
  ) {
    throw new DomainError('VALIDATION', 'The ticket tier must belong to a valid event.');
  }
  assertTicketTier(tier);
  assertQuantity(quantity);

  if (
    !referenceLookup
    || typeof referenceLookup.has !== 'function'
    || typeof referenceLookup.add !== 'function'
    || typeof referenceLookup.get !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'A booking reference lookup is required.');
  }
  if (typeof referenceGenerator !== 'function') {
    throw new DomainError('VALIDATION', 'A booking reference generator must be a function.');
  }
  if (typeof reserveInventory !== 'function' || typeof releaseInventory !== 'function') {
    throw new DomainError('VALIDATION', 'Inventory operations must be functions.');
  }
  if (quantity > availableTickets(tier)) {
    throw new DomainError('SOLD_OUT', 'Not enough tickets remain in this tier.');
  }

  const totalPriceKobo = tier.priceKobo * quantity;
  if (!Number.isSafeInteger(totalPriceKobo)) {
    throw new DomainError('VALIDATION', 'Booking total must be a safe integer amount in kobo.');
  }

  const reference = referenceGenerator();
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new DomainError('VALIDATION', 'Booking reference generator returned an invalid reference.');
  }
  const normalizedReference = reference.trim();
  if (referenceLookup.has(normalizedReference)) {
    throw new DomainError('DUPLICATE_REFERENCE', 'Booking references must be unique.');
  }

  const booking = {
    id: randomUUID(),
    reference: normalizedReference,
    eventId: event.id,
    attendeeId,
    tierId: tier.id,
    quantity,
    unitPriceKobo: tier.priceKobo,
    totalPriceKobo,
    status: 'pending',
  };

  reserveInventory(event, tier, quantity);
  try {
    referenceLookup.add(booking);
  } catch (error) {
    releaseInventory(event, tier, quantity);
    throw error;
  }
  bookingLookups.set(booking, referenceLookup);
  return booking;
}

export function cancelBooking(booking, tier, referenceLookup) {
  const registeredLookup = referenceLookup === undefined
    ? booking && typeof booking === 'object' ? bookingLookups.get(booking) : undefined
    : referenceLookup;

  if (
    !booking
    || !registeredLookup
    || typeof registeredLookup.get !== 'function'
    || registeredLookup.get(booking.reference) !== booking
  ) {
    throw new DomainError('BOOKING_NOT_FOUND', 'Only a registered canonical booking can be cancelled.');
  }
  assertBookingCanTransition(booking, 'cancelled');
  if (!tier || booking.tierId !== tier.id) {
    throw new DomainError('VALIDATION', 'The booking must be cancelled against its ticket tier.');
  }

  releaseTickets(tier, booking.quantity);
  return transitionBooking(booking, 'cancelled');
}
