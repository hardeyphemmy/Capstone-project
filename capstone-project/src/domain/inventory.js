import { DomainError } from './errors.js';
import { assertTicketTier } from './ticket-tier.js';

function assertQuantity(quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new DomainError('VALIDATION', 'Inventory quantity must be a positive whole number.');
  }
}

export function availableTickets(tier) {
  assertTicketTier(tier);
  return tier.capacity - tier.sold;
}

export function reserveTickets(tier, quantity) {
  assertTicketTier(tier);
  assertQuantity(quantity);
  if (quantity > availableTickets(tier)) {
    throw new DomainError('SOLD_OUT', 'Not enough tickets remain in this tier.');
  }
  tier.sold += quantity;
  return availableTickets(tier);
}

export function releaseTickets(tier, quantity) {
  assertTicketTier(tier);
  assertQuantity(quantity);
  if (quantity > tier.sold) {
    throw new DomainError('INVENTORY_MISMATCH', 'Cannot release more tickets than have been sold.');
  }
  tier.sold -= quantity;
  return availableTickets(tier);
}
