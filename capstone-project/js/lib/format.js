// Money and text formatting. Money is always stored as whole kobo (integers)
// and only converted to a display string here, at the edge.
const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** 1500000 -> "₦15,000". 0 -> "Free". */
export function formatPrice(kobo) {
  if (!Number.isInteger(kobo) || kobo < 0) throw new TypeError('Price must be a whole number of kobo');
  return kobo === 0 ? 'Free' : naira.format(kobo / 100);
}

/** Like formatPrice but a free total reads as "₦0" (used in booking totals). */
export function formatTotal(kobo) {
  if (!Number.isInteger(kobo) || kobo < 0) throw new TypeError('Total must be a whole number of kobo');
  return naira.format(kobo / 100);
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Two-letter initials for avatar placeholders. */
export function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}
