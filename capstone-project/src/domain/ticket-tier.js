import { randomUUID } from 'node:crypto';
import { DomainError } from './errors.js';

export function assertTicketTier(tier) {
  if (
    !tier
    || typeof tier.id !== 'string'
    || tier.id.trim() === ''
    || typeof tier.name !== 'string'
    || tier.name.trim() === ''
    || !Number.isSafeInteger(tier.priceKobo)
    || tier.priceKobo < 0
    || !Number.isSafeInteger(tier.capacity)
    || tier.capacity < 1
    || !Number.isSafeInteger(tier.sold)
    || tier.sold < 0
    || tier.sold > tier.capacity
  ) {
    throw new DomainError('VALIDATION', 'Ticket tier fields or inventory are invalid.');
  }
}

export function createTicketTier({ name, priceKobo, capacity } = {}) {
  const tier = {
    id: randomUUID(),
    name: typeof name === 'string' ? name.trim() : name,
    priceKobo,
    capacity,
    sold: 0,
  };
  assertTicketTier(tier);
  return tier;
}
