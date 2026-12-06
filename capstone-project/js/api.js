// The ONLY file that knows where data comes from.
// Pages call these functions and never import mock data directly, so the
// real fetch() calls (Build 7) can replace the bodies without touching any page.
//
// Read-only functions return mock data after a short delay so loading states are real.
// Anything that would change server state is NOT faked: it throws ApiError with
// code NOT_IMPLEMENTED, and the UI says so plainly.
import { buildEvents, CATEGORIES } from './data/events.js';

const LATENCY_MS = 350;

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Developer switch to preview states: add ?mock=error or ?mock=empty to any page URL.
const mockMode = () => new URLSearchParams(globalThis.location?.search).get('mock');

async function simulate(produce) {
  await wait(LATENCY_MS);
  if (mockMode() === 'error') throw new ApiError('NETWORK', 'The event service did not respond.');
  return produce();
}

// Built once per page load so every call sees the same events.
let cache;
const allEvents = () => (cache ??= buildEvents());

const clone = (value) => structuredClone(value);

/** All published events, soonest first. */
export function listEvents() {
  return simulate(() => (mockMode() === 'empty' ? [] : clone(allEvents())));
}

export function listFeaturedEvents() {
  return simulate(() => (mockMode() === 'empty' ? [] : clone(allEvents().filter((e) => e.featured))));
}

export function getEvent(id) {
  return simulate(() => {
    const event = allEvents().find((e) => e.id === id);
    if (!event || mockMode() === 'empty') throw new ApiError('NOT_FOUND', 'We could not find that event.');
    return clone(event);
  });
}

export function listCategories() {
  return Promise.resolve(clone(CATEGORIES));
}

export const NOT_IMPLEMENTED_MESSAGES = {
  booking: 'Booking is not connected yet. Payments and ticket holds arrive in Builds 4 to 7.',
  login: 'Sign-in is not connected yet. Accounts and roles arrive in Build 7.',
  register: 'Account creation is not connected yet. Accounts and roles arrive in Build 7.',
};

// ---- Not built yet: these never pretend to succeed. ----
export async function createBooking() {
  await wait(LATENCY_MS);
  throw new ApiError('NOT_IMPLEMENTED', NOT_IMPLEMENTED_MESSAGES.booking);
}

export async function login() {
  await wait(LATENCY_MS);
  throw new ApiError('NOT_IMPLEMENTED', NOT_IMPLEMENTED_MESSAGES.login);
}

export async function register() {
  await wait(LATENCY_MS);
  throw new ApiError('NOT_IMPLEMENTED', NOT_IMPLEMENTED_MESSAGES.register);
}
