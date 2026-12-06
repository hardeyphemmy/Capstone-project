// Sorting for event lists. Returns a new array; ties keep their original order
// because Array.prototype.toSorted is stable. (Build 2 replaces this with a
// merge sort written by hand, as the milestone requires.)
import { cheapestAvailableTier, seatsLeft } from './booking.js';

// Sold-out events have no purchasable price, so they sort after priced ones.
const priceKey = (event, fallback) => cheapestAvailableTier(event)?.priceKobo ?? fallback;

const comparators = {
  date: (a, b) => new Date(a.startsAt) - new Date(b.startsAt),
  'price-asc': (a, b) => priceKey(a, Infinity) - priceKey(b, Infinity),
  'price-desc': (a, b) => priceKey(b, -Infinity) - priceKey(a, -Infinity),
  availability: (a, b) => seatsLeft(b) - seatsLeft(a),
};

export const SORT_OPTIONS = Object.keys(comparators);

export function sortEvents(events, key = 'date') {
  return events.toSorted(comparators[key] ?? comparators.date);
}
