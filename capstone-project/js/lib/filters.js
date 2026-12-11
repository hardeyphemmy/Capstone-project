// Search and filter logic for the Explore page. Pure functions: they never
// change the list they receive (see Build 2 in docs/milestones.md).
import { dateRangeFor, DATE_PRESETS } from './dates.js';
import { cheapestAvailableTier } from './booking.js';

export const DEFAULT_CRITERIA = Object.freeze({
  q: '',
  category: 'all',
  city: 'all',
  mode: 'all', // 'all' | 'in-person' | 'online'
  date: 'any',
  from: '',
  to: '',
  minPrice: '',
  maxPrice: '',
});

/** Reads criteria from a URLSearchParams, ignoring unknown or malformed values. */
export function criteriaFromParams(params) {
  const pick = (key) => (params.get(key) ?? DEFAULT_CRITERIA[key]).trim();
  const mode = pick('mode');
  const date = pick('date');
  return {
    q: pick('q'),
    category: pick('category') || 'all',
    city: pick('city') || 'all',
    mode: ['in-person', 'online'].includes(mode) ? mode : 'all',
    date: DATE_PRESETS.some((preset) => preset.value === date) ? date : 'any',
    from: pick('from'),
    to: pick('to'),
    minPrice: pick('minPrice'),
    maxPrice: pick('maxPrice'),
  };
}

/** Writes only non-default criteria, so URLs stay short and shareable. */
export function criteriaToParams(criteria) {
  const params = new URLSearchParams();
  for (const [key, defaultValue] of Object.entries(DEFAULT_CRITERIA)) {
    const value = (criteria[key] ?? defaultValue).toString().trim();
    if (value && value !== defaultValue) params.set(key, value);
  }
  return params;
}

export function countActiveFilters(criteria) {
  return Object.keys(DEFAULT_CRITERIA).filter((key) => {
    if (key === 'from' || key === 'to') return false; // counted via "date"
    const value = String(criteria[key] ?? DEFAULT_CRITERIA[key]).trim();
    return value !== DEFAULT_CRITERIA[key];
  }).length;
}

function matchesText(event, query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    event.title,
    event.summary,
    event.category,
    event.city ?? '',
    event.venue ?? '',
    event.organizer.name,
  ]
    .join(' ')
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function filterEvents(events, criteria, now = new Date()) {
  const c = { ...DEFAULT_CRITERIA, ...criteria };
  const range = dateRangeFor(c.date, now, { from: c.from, to: c.to });
  const minimum = c.minPrice === '' ? null : Number(c.minPrice);
  const maximum = c.maxPrice === '' ? null : Number(c.maxPrice);
  if ((minimum !== null && (!Number.isFinite(minimum) || minimum < 0))
    || (maximum !== null && (!Number.isFinite(maximum) || maximum < 0))
    || (minimum !== null && maximum !== null && minimum > maximum)) return [];

  return events.filter((event) => {
    if (!matchesText(event, c.q)) return false;
    if (c.category !== 'all' && event.category !== c.category) return false;
    if (c.mode !== 'all' && event.mode !== c.mode) return false;
    // Online events have no city, so choosing a city shows in-person events only.
    if (c.city !== 'all' && event.city !== c.city) return false;
    const start = new Date(event.startsAt);
    if (range.from && start < range.from) return false;
    if (range.to && start >= range.to) return false;
    const cheapestPrice = cheapestAvailableTier(event)?.priceKobo / 100;
    if (cheapestPrice === undefined) return false;
    if (minimum !== null && cheapestPrice < minimum) return false;
    if (maximum !== null && cheapestPrice > maximum) return false;
    return true;
  });
}
