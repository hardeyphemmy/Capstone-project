// Date helpers. The platform runs on Nigerian time (WAT, UTC+1, no daylight saving),
// so "today" and "this weekend" are always calculated in Africa/Lagos, not in
// the visitor's browser time zone.
export const TIME_ZONE = 'Africa/Lagos';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const OFFSET_MS = HOUR_MS; // WAT = UTC+1

/** Calendar parts of an instant, as seen in Lagos. */
export function lagosParts(date) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(), // 0 = Sunday
  };
}

/** The instant at which the given Lagos calendar day starts. */
export function lagosDate(year, month, day, hour = 0, minute = 0) {
  return new Date(Date.UTC(year, month, day, hour, minute) - OFFSET_MS);
}

export function startOfLagosDay(date) {
  const { year, month, day } = lagosParts(date);
  return lagosDate(year, month, day);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

/** A time on the Lagos day that is `dayOffset` days after `base`'s Lagos day. */
export function atLagos(base, dayOffset, hour, minute = 0) {
  const { year, month, day } = lagosParts(base);
  return lagosDate(year, month, day + dayOffset, hour, minute);
}

/** Parses 'YYYY-MM-DD' as a Lagos calendar day. Returns null when invalid. */
export function parseDateInput(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = lagosDate(year, month - 1, day);
  const check = lagosParts(date);
  const valid = check.year === year && check.month === month - 1 && check.day === day;
  return valid ? date : null;
}

export const DATE_PRESETS = [
  { value: 'any', label: 'Any date' },
  { value: 'today', label: 'Today' },
  { value: 'weekend', label: 'This weekend' },
  { value: 'week', label: 'Next 7 days' },
  { value: 'month', label: 'Next 30 days' },
  { value: 'custom', label: 'Pick dates' },
];

/**
 * Turns a date preset into a half-open range [from, to). Either end may be
 * null, which means "no limit" on that side.
 */
export function dateRangeFor(preset, now, custom = {}) {
  const today = startOfLagosDay(now);
  switch (preset) {
    case 'today':
      return { from: today, to: addDays(today, 1) };
    case 'weekend': {
      const { weekday } = lagosParts(now);
      if (weekday === 0) return { from: today, to: addDays(today, 1) }; // Sunday
      const saturday = weekday === 6 ? today : addDays(today, 6 - weekday);
      return { from: saturday, to: addDays(saturday, 2) }; // Saturday and Sunday
    }
    case 'week':
      return { from: today, to: addDays(today, 7) };
    case 'month':
      return { from: today, to: addDays(today, 30) };
    case 'custom': {
      const from = parseDateInput(custom.from);
      const lastDay = parseDateInput(custom.to);
      return { from, to: lastDay ? addDays(lastDay, 1) : null };
    }
    default:
      return { from: null, to: null };
  }
}

// ---------- Display formatting ----------
const fmt = (options) => new Intl.DateTimeFormat('en-NG', { timeZone: TIME_ZONE, ...options });
const dayShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const dayLong = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeOnly = fmt({ hour: 'numeric', minute: '2-digit', hour12: true });
const monthShort = fmt({ month: 'short' });
const dayNumber = fmt({ day: 'numeric' });

export const formatDayShort = (date) => dayShort.format(date);
export const formatDayLong = (date) => dayLong.format(date);
export const formatTime = (date) => timeOnly.format(date).replace(/\s/g, ' ').toLowerCase();
export const formatMonthShort = (date) => monthShort.format(date);
export const formatDayNumber = (date) => dayNumber.format(date);

export function formatTimeRange(start, end) {
  return `${formatTime(start)} – ${formatTime(end)} WAT`;
}
