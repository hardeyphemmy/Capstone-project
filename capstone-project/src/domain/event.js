import { randomUUID } from 'node:crypto';
import { DomainError } from './errors.js';
import { assertTicketTier } from './ticket-tier.js';

const EVENT_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)?)?$/;

export function isValidEventDate(value) {
  if (typeof value !== 'string') return false;
  const match = EVENT_DATE_PATTERN.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const daysInMonth = [
    31,
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1];
}

export function createEvent({ title, city, venue, date } = {}) {
  for (const [field, value] of Object.entries({ title, city, venue })) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new DomainError('VALIDATION', `Event ${field} is required.`);
    }
  }

  if (typeof date !== 'string' || !isValidEventDate(date)) {
    throw new DomainError('VALIDATION', 'Event date must be a valid ISO calendar date or timestamp.');
  }

  return {
    id: randomUUID(),
    title: title.trim(),
    city: city.trim(),
    venue: venue.trim(),
    date,
    publicationStatus: 'draft',
    tiers: [],
  };
}

export function publishEvent(event) {
  if (!event || !Array.isArray(event.tiers) || !['draft', 'unpublished', 'published'].includes(event.publicationStatus)) {
    throw new DomainError('VALIDATION', 'A valid event with a publication status is required.');
  }
  if (event.publicationStatus === 'published') {
    throw new DomainError('INVALID_STATE', 'An already published event cannot be published again.');
  }

  event.publicationStatus = 'published';
  return event;
}

export function unpublishEvent(event) {
  if (!event || !Array.isArray(event.tiers) || !['draft', 'unpublished', 'published'].includes(event.publicationStatus)) {
    throw new DomainError('VALIDATION', 'A valid event with a publication status is required.');
  }
  if (event.publicationStatus !== 'published') {
    throw new DomainError('INVALID_STATE', 'Only a published event can be unpublished.');
  }

  event.publicationStatus = 'unpublished';
  return event;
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
