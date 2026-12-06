// Distinct cities (in-person events only) for city filters and dropdowns.
export function citiesFrom(events) {
  return [...new Set(events.map((event) => event.city).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
