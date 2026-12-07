import { DomainError } from './errors.js';
import { availableTickets } from './inventory.js';
import { isValidEventDate } from './event.js';
import { mergeSort } from './merge-sort.js';

function isMissing(value) {
  return value === undefined || value === null || value === '';
}

function parseBoundary(value, name) {
  if (isMissing(value)) return null;
  if (typeof value !== 'string' || !isValidEventDate(value)) {
    throw new DomainError('VALIDATION', `${name} must be a valid ISO date or timestamp.`);
  }
  return Date.parse(value);
}

function priceBound(value, name) {
  if (isMissing(value)) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('VALIDATION', `${name} must be a non-negative integer amount in kobo.`);
  }
  return value;
}

function eventDate(event) {
  const value = event?.date ?? event?.startsAt;
  if (typeof value !== 'string' || !isValidEventDate(value)) return null;
  return Date.parse(value);
}

function eventTiers(event) {
  if (!event || !Object.hasOwn(event, 'tiers')) return [];
  if (!Array.isArray(event.tiers)) {
    throw new DomainError('VALIDATION', 'Event ticket tiers must be an array.');
  }
  return event.tiers;
}

function availableTierPrices(event) {
  const prices = [];
  for (const tier of eventTiers(event)) {
    if (availableTickets(tier) > 0) prices.push(tier.priceKobo);
  }
  return prices;
}

function textFor(event) {
  const organizer = typeof event?.organizer === 'string'
    ? event.organizer
    : event?.organizer?.name;
  return [
    event?.title,
    event?.summary,
    event?.category,
    event?.city,
    event?.venue,
    organizer,
  ]
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase();
}

function normalizedCriteria(criteria) {
  if (criteria === undefined || criteria === null) return {};
  if (typeof criteria !== 'object' || Array.isArray(criteria)) {
    throw new DomainError('VALIDATION', 'Event search criteria must be an object.');
  }

  const text = criteria.text ?? criteria.q ?? '';
  const city = criteria.city ?? '';
  if (typeof text !== 'string' || typeof city !== 'string') {
    throw new DomainError('VALIDATION', 'Text and city criteria must be strings.');
  }

  const from = parseBoundary(criteria.from, 'Start date');
  const to = parseBoundary(criteria.to, 'End date');
  if (from !== null && to !== null && from > to) {
    throw new DomainError('VALIDATION', 'The end date must not be before the start date.');
  }

  const minPriceKobo = priceBound(criteria.minPriceKobo, 'Minimum price');
  const maxPriceKobo = priceBound(criteria.maxPriceKobo, 'Maximum price');
  if (minPriceKobo !== null && maxPriceKobo !== null && minPriceKobo > maxPriceKobo) {
    throw new DomainError('VALIDATION', 'Minimum price must not exceed maximum price.');
  }

  return {
    terms: text.toLowerCase().trim().split(/\s+/).filter(Boolean),
    city: city.trim().toLowerCase(),
    from,
    to,
    minPriceKobo,
    maxPriceKobo,
  };
}

function matchesPriceRange(event, criteria) {
  if (criteria.minPriceKobo === null && criteria.maxPriceKobo === null) return true;

  return availableTierPrices(event).some((price) =>
    (criteria.minPriceKobo === null || price >= criteria.minPriceKobo)
    && (criteria.maxPriceKobo === null || price <= criteria.maxPriceKobo));
}

export function filterEvents(events, criteria = {}) {
  if (!Array.isArray(events)) {
    throw new DomainError('VALIDATION', 'Events must be provided as an array.');
  }

  const normalized = normalizedCriteria(criteria);
  return events.filter((event) => {
    if (!event || typeof event !== 'object') return false;

    const searchableText = textFor(event);
    if (!normalized.terms.every((term) => searchableText.includes(term))) return false;
    if (
      normalized.city
      && normalized.city !== 'all'
      && String(event.city ?? '').trim().toLowerCase() !== normalized.city
    ) {
      return false;
    }

    if (normalized.from !== null || normalized.to !== null) {
      const start = eventDate(event);
      if (start === null) return false;
      if (normalized.from !== null && start < normalized.from) return false;
      if (normalized.to !== null && start >= normalized.to) return false;
    }

    return matchesPriceRange(event, normalized);
  });
}

export function searchEvents(events, criteria = {}) {
  return filterEvents(events, criteria).filter((event) => event.publicationStatus === 'published');
}

function compareNumbers(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function cheapestAvailablePrice(event) {
  let cheapest = Infinity;
  for (const price of availableTierPrices(event)) {
    if (price < cheapest) cheapest = price;
  }
  return cheapest;
}

function totalAvailability(event) {
  return eventTiers(event).reduce(
    (total, tier) => total + BigInt(availableTickets(tier)),
    0n,
  );
}

function compareDates(left, right) {
  return compareNumbers(eventDate(left) ?? Infinity, eventDate(right) ?? Infinity);
}

function comparePrices(left, right) {
  return compareNumbers(cheapestAvailablePrice(left), cheapestAvailablePrice(right));
}

function comparePricesDescending(left, right) {
  const leftPrice = cheapestAvailablePrice(left);
  const rightPrice = cheapestAvailablePrice(right);
  if (leftPrice === Infinity || rightPrice === Infinity) {
    return compareNumbers(leftPrice, rightPrice);
  }
  return compareNumbers(rightPrice, leftPrice);
}

const SORT_COMPARATORS = {
  date: compareDates,
  price: comparePrices,
  'price-asc': comparePrices,
  'price-desc': comparePricesDescending,
  availability: (left, right) => compareNumbers(totalAvailability(right), totalAvailability(left)),
};

export const SORT_OPTIONS = Object.freeze(Object.keys(SORT_COMPARATORS));

export function sortEvents(events, key = 'date') {
  if (!Array.isArray(events)) {
    throw new DomainError('VALIDATION', 'Events must be provided as an array.');
  }
  const compare = Object.hasOwn(SORT_COMPARATORS, key) ? SORT_COMPARATORS[key] : undefined;
  if (!compare) {
    throw new DomainError('VALIDATION', `Unsupported event sort option: ${key}`);
  }
  return mergeSort(events, compare);
}
