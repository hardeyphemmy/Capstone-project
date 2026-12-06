// Pure booking-selection rules used by the event page.
// These mirror the rules in docs/user-stories.md (S06). The server will enforce
// them again later: the browser is never the authority.
export const MAX_TICKETS_PER_BOOKING = 10;

export const remaining = (tier) => Math.max(0, tier.capacity - tier.sold);
export const isTierSoldOut = (tier) => remaining(tier) === 0;
export const isEventSoldOut = (event) => event.tiers.every(isTierSoldOut);

/** Total seats still unsold across all tiers. */
export const seatsLeft = (event) => event.tiers.reduce((sum, tier) => sum + remaining(tier), 0);
export const totalCapacity = (event) => event.tiers.reduce((sum, tier) => sum + tier.capacity, 0);

/** 'sold-out' | 'low' | 'available' */
export function availability(event) {
  if (isEventSoldOut(event)) return 'sold-out';
  const left = seatsLeft(event);
  return left <= 10 || left / totalCapacity(event) <= 0.1 ? 'low' : 'available';
}

/** Cheapest tier that can still be bought, or null if everything is sold out. */
export function cheapestAvailableTier(event) {
  const open = event.tiers.filter((tier) => !isTierSoldOut(tier));
  if (open.length === 0) return null;
  return open.reduce((best, tier) => (tier.priceKobo < best.priceKobo ? tier : best));
}

/** Highest quantity the user may pick for this tier right now. */
export function maxSelectable(tier, selection) {
  const others = Object.entries(selection)
    .filter(([tierId]) => tierId !== tier.id)
    .reduce((sum, [, qty]) => sum + (Number.isInteger(qty) && qty > 0 ? qty : 0), 0);
  return Math.max(0, Math.min(remaining(tier), MAX_TICKETS_PER_BOOKING - others));
}

/** Returns a new selection with the tier's quantity changed (never mutates). */
export function setQuantity(selection, tier, requested) {
  const qty = Number.isInteger(requested) ? requested : 0;
  const clamped = Math.max(0, Math.min(qty, maxSelectable(tier, selection)));
  const next = { ...selection, [tier.id]: clamped };
  if (clamped === 0) delete next[tier.id];
  return next;
}

/** Line items and totals for the booking summary. */
export function summarize(event, selection) {
  const lines = event.tiers
    .filter((tier) => selection[tier.id] > 0)
    .map((tier) => ({
      tierId: tier.id,
      name: tier.name,
      quantity: selection[tier.id],
      unitKobo: tier.priceKobo,
      lineKobo: tier.priceKobo * selection[tier.id],
    }));
  return {
    lines,
    totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    totalKobo: lines.reduce((sum, line) => sum + line.lineKobo, 0),
  };
}
