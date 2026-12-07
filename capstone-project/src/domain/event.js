import { randomUUID } from 'node:crypto';
import { DomainError } from './errors.js';
import { assertTicketTier } from './ticket-tier.js';

export function createEvent({ title, city, venue, date } = {}) {
  for (const [field, value] of Object.entries({ title, city, venue })) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new DomainError('VALIDATION', `Event ${field} is required.`);
    }
  }

  if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) {
    throw new DomainError('VALIDATION', 'Event date must be a valid date string.');
  }

  return {
    id: randomUUID(),
    title: title.trim(),
    city: city.trim(),
    venue: venue.trim(),
    date,
    tiers: [],
  };
}

export function addTicketTier(event, tier) {
  if (!event || typeof event.id !== 'string' || !Array.isArray(event.tiers)) {
    throw new DomainError('VALIDATION', 'A valid event is required.');
  }
  assertTicketTier(tier);
  if (event.tiers.some((existing) => existing.id === tier.id)) {
    throw new DomainError('DUPLICATE_TIER', 'Ticket tier IDs must be unique within an event.');
  }

  event.tiers.push(tier);
  return event;
}
