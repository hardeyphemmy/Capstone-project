// The ONLY file that knows where data comes from.
// Pages call these functions and never import mock data directly, so the
// real fetch() calls (Build 7) can replace the bodies without touching any page.
//
// All frontend data stays behind this file, including the Build 6 mock checkout.
import { buildEvents, CATEGORIES } from "./data/events.js";
import { MAX_TICKETS_PER_BOOKING } from "./lib/booking.js";


const LATENCY_MS = 350;
export const CHECKOUT_DURATION_MS = 5 * 60 * 1000;
export const MOCK_PAYMENT_CARDS = Object.freeze({
  success: "4242424242424242",
  decline: "4000000000000002",
});

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

let csrfToken;
let csrfRecoveryPromise;
const CSRF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

async function apiRequest(path, { method = "GET", body, csrf = false } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (csrf) {
    if (!csrfToken) {
      throw new ApiError(
        "INVALID_CSRF_TOKEN",
        "Your session token is unavailable. Please sign in again.",
      );
    }
    headers["X-CSRF-Token"] = csrfToken;
  }

  const serializedBody = body === undefined ? undefined : JSON.stringify(body);
  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: "same-origin",
      ...(serializedBody === undefined ? {} : { body: serializedBody }),
    });
  } catch {
    throw new ApiError(
      "NETWORK",
      "Could not reach the server. Check your connection and try again.",
    );
  }
  if (response.status === 401) csrfToken = undefined;

  let payload;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) {
      throw new ApiError(
        "HTTP_ERROR",
        `The server returned an error (${response.status}).`,
      );
    }
    throw new ApiError(
      "INVALID_RESPONSE",
      "The server returned an invalid response.",
    );
  }

  if (!response.ok) {
    const error = payload?.error;
    if (typeof error?.code === "string" && typeof error?.message === "string") {
      if (csrf && error.code === "INVALID_CSRF_TOKEN") csrfToken = undefined;
      throw new ApiError(error.code, error.message);
    }
    throw new ApiError(
      "HTTP_ERROR",
      `The server returned an error (${response.status}).`,
    );
  }
  if (!payload || !Object.hasOwn(payload, "data")) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "The server returned an invalid response.",
    );
  }
  return payload.data;
}

function rememberCsrfToken(token) {
  if (typeof token !== "string" || !CSRF_TOKEN_PATTERN.test(token)) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "The server did not return a valid CSRF token.",
    );
  }
  csrfToken = token;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Developer switch to preview states: add ?mock=error or ?mock=empty to any page URL.
const mockMode = () =>
  new URLSearchParams(globalThis.location?.search).get("mock");

async function simulate(produce) {
  await wait(LATENCY_MS);
  if (mockMode() === "error")
    throw new ApiError("NETWORK", "The event service did not respond.");
  return produce();
}

// Built once per page load so every call sees the same events.
let cache;
const allEvents = () => (cache ??= buildEvents());
const bookings = new Map();
const backendBookings = new Map();
let nextBookingId = 0;

const clone = (value) => structuredClone(value);
const backendEvents = new Map();

function presentBackendEvent(event) {
  const presented = {
    ...event,
    backend: true,
    summary: `${event.title} in ${event.city}`,
    description: [],
    category: "Events",
    mode: "in-person",
    address: event.city,
    startsAt: event.date,
    endsAt: new Date(Date.parse(event.date) + 2 * 60 * 60 * 1000).toISOString(),
    featured: false,
    image: "community.svg",
    organizer: {
      name: "Event organizer",
      bio: "Hosted on Gatherly.",
      eventsHosted: 1,
    },
    tiers: event.tiers.map((tier) => ({ ...tier, description: "" })),
  };
  backendEvents.set(presented.id, presented);
  return presented;
}

async function loadBackendEvents() {
  return (await apiRequest("/api/events")).map(presentBackendEvent);
}

function findBooking(reference) {
  const record = bookings.get(reference);
  if (!record)
    throw new ApiError("BOOKING_NOT_FOUND", "We could not find that checkout.");
  return record;
}

function releaseBooking(record) {
  if (record.booking.status !== "pending") return;
  for (const reservation of record.reservations) {
    reservation.tier.sold -= reservation.quantity;
  }
  record.booking.status = "expired";
}

/** All published events, soonest first. */
export function listEvents() {
  return simulate(async () => {
    if (mockMode() === "empty") return [];
    try {
      const events = await loadBackendEvents();
      return clone(events.length ? events : allEvents());
    } catch {
      return clone(allEvents());
    }
  });
}

export function listFeaturedEvents() {
  return simulate(() =>
    mockMode() === "empty" ? [] : clone(allEvents().filter((e) => e.featured)),
  );
}

export function getEvent(id) {
  return simulate(async () => {
    if (mockMode() === "empty")
      throw new ApiError("NOT_FOUND", "We could not find that event.");
    try {
      const live =
        backendEvents.get(id) ??
        (await loadBackendEvents()).find((event) => event.id === id);
      if (live) return clone(live);
    } catch {
      // Keep sample events available while the live event API is unavailable.
    }
    const event = allEvents().find((e) => e.id === id);
    if (!event || mockMode() === "empty")
      throw new ApiError("NOT_FOUND", "We could not find that event.");
    return clone(event);
  });
}

export function listCategories() {
  return Promise.resolve(clone(CATEGORIES));
}

/** Reserve selected mock tickets and create a pending checkout. */
export function createBooking({ eventId, selection } = {}) {
  const backendEvent = backendEvents.get(eventId);
  if (backendEvent) {
    if (!selection || Object.keys(selection).length !== 1) {
      return Promise.reject(
        new ApiError(
          "VALIDATION",
          "Choose tickets from one tier at a time for a live event.",
        ),
      );
    }
    const [tierId, quantity] = Object.entries(selection)[0];
    return apiRequest(`/api/events/${encodeURIComponent(eventId)}/bookings`, {
      method: "POST",
      body: { tierId, quantity },
      csrf: true,
    }).then((booking) =>
      rememberBackendBooking(
        toCheckoutBooking(
          booking,
          backendEvent,
          backendEvent.tiers.find((tier) => tier.id === tierId),
        ),
      ),
    );
  }
  return simulate(() => {
    if (
      typeof eventId !== "string" ||
      !selection ||
      typeof selection !== "object" ||
      Array.isArray(selection)
    ) {
      throw new ApiError(
        "VALIDATION",
        "Choose an event and ticket quantities to continue.",
      );
    }

    const event = allEvents().find((candidate) => candidate.id === eventId);
    if (!event)
      throw new ApiError("NOT_FOUND", "We could not find that event.");

    let totalQuantity = 0;
    let totalPriceKobo = 0;
    const reservations = [];
    const lines = [];

    for (const [tierId, quantity] of Object.entries(selection)) {
      if (!Number.isSafeInteger(quantity) || quantity < 1) {
        throw new ApiError(
          "VALIDATION",
          "Ticket quantities must be positive whole numbers.",
        );
      }
      totalQuantity += quantity;
      if (totalQuantity > MAX_TICKETS_PER_BOOKING) {
        throw new ApiError(
          "VALIDATION",
          `You can book up to ${MAX_TICKETS_PER_BOOKING} tickets.`,
        );
      }

      const tier = event.tiers.find((candidate) => candidate.id === tierId);
      if (!tier)
        throw new ApiError(
          "NOT_FOUND",
          "We could not find one of those ticket tiers.",
        );
      if (quantity > Math.max(0, tier.capacity - tier.sold)) {
        throw new ApiError(
          "SOLD_OUT",
          `${tier.name} does not have enough tickets available.`,
        );
      }

      const lineKobo = tier.priceKobo * quantity;
      if (!Number.isSafeInteger(lineKobo)) {
        throw new ApiError(
          "VALIDATION",
          "The checkout total is outside the supported range.",
        );
      }
      totalPriceKobo += lineKobo;
      if (!Number.isSafeInteger(totalPriceKobo)) {
        throw new ApiError(
          "VALIDATION",
          "The checkout total is outside the supported range.",
        );
      }
      reservations.push({ tier, quantity });
      lines.push({
        tierId: tier.id,
        name: tier.name,
        quantity,
        unitKobo: tier.priceKobo,
        lineKobo,
      });
    }

    if (totalQuantity < 1) {
      throw new ApiError(
        "VALIDATION",
        "Select at least one ticket to continue.",
      );
    }

    for (const reservation of reservations) {
      reservation.tier.sold += reservation.quantity;
    }

    const createdAt = Date.now();
    const reference = `MOCK-${createdAt.toString(36)}-${(++nextBookingId).toString(36)}`;
    const booking = {
      reference,
      eventId: event.id,
      eventTitle: event.title,
      startsAt: event.startsAt,
      lines,
      totalQuantity,
      totalPriceKobo,
      status: "pending",
      createdAt,
      expiresAt: createdAt + CHECKOUT_DURATION_MS,
    };
    bookings.set(reference, { booking, reservations });
    return clone(booking);
  });
}

/** Pay a pending mock checkout; only the documented demo cards are accepted. */
export function payBooking(reference, { cardNumber } = {}) {
  const backendBooking = backendBookings.get(reference);
  if (backendBooking) {
    return apiRequest(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
      method: "POST",
      csrf: true,
    }).then((booking) => ({ ...backendBooking, status: booking.status }));
  }
  return simulate(() => {
    const record = findBooking(reference);
    if (
      record.booking.status === "pending" &&
      Date.now() >= record.booking.expiresAt
    ) {
      releaseBooking(record);
      throw new ApiError(
        "CHECKOUT_EXPIRED",
        "This checkout expired. Choose tickets again to start a new checkout.",
      );
    }
    if (record.booking.status === "expired") {
      throw new ApiError(
        "CHECKOUT_EXPIRED",
        "This checkout has expired. Choose tickets again to start a new checkout.",
      );
    }
    if (record.booking.status !== "pending") {
      throw new ApiError(
        "INVALID_STATE",
        "This checkout can no longer be paid.",
      );
    }

    const normalizedCard =
      typeof cardNumber === "string" ? cardNumber.replace(/\s/g, "") : "";
    if (normalizedCard === MOCK_PAYMENT_CARDS.decline) {
      throw new ApiError(
        "PAYMENT_DECLINED",
        "The mock card was declined. Check the card number and try again.",
      );
    }
    if (normalizedCard !== MOCK_PAYMENT_CARDS.success) {
      throw new ApiError(
        "PAYMENT_DECLINED",
        "Use the documented mock success or decline card number.",
      );
    }

    record.booking.status = "paid";
    return clone(record.booking);
  });
}

/** Expire a pending checkout and release its mock inventory once. */
export async function expireBooking(reference) {
  const record = findBooking(reference);
  if (record.booking.status === "expired") return clone(record.booking);
  if (record.booking.status !== "pending") {
    throw new ApiError("INVALID_STATE", "Only a pending checkout can expire.");
  }
  if (Date.now() < record.booking.expiresAt) {
    throw new ApiError("INVALID_STATE", "This checkout has not expired yet.");
  }
  releaseBooking(record);
  return clone(record.booking);
}

function toCheckoutBooking(booking, event, tier) {
  return {
    ...booking,
    backend: true,
    eventTitle: event.title,
    totalQuantity: booking.quantity,
    totalPriceKobo: booking.totalPriceKobo,
    createdAt: Date.parse(booking.createdAt),
    expiresAt: Date.parse(booking.expiresAt),
    lines: [
      {
        tierId: booking.tierId,
        name: tier?.name ?? "Ticket",
        quantity: booking.quantity,
        unitKobo: booking.unitPriceKobo,
        lineKobo: booking.totalPriceKobo,
      },
    ],
  };
}

function rememberBackendBooking(booking) {
  backendBookings.set(booking.reference, booking);
  return booking;
}

export async function listWaitlistOffers() {
  const [offers, events] = await Promise.all([
    apiRequest("/api/waitlist/offers"),
    loadBackendEvents(),
  ]);
  const eventById = new Map(events.map((event) => [event.id, event]));
  return offers.map((offer) => {
    const event = eventById.get(offer.eventId);
    const tier = event?.tiers.find(
      (candidate) => candidate.id === offer.tierId,
    );
    return {
      ...offer,
      eventTitle: event?.title ?? "Gatherly event",
      tierName: tier?.name ?? "Ticket tier",
      event,
    };
  });
}

export async function joinWaitlist({ eventId, tierId, quantity }) {
  return apiRequest("/api/waitlist", {
    method: "POST",
    body: { eventId, tierId, quantity },
    csrf: true,
  });
}

export async function acceptWaitlistOffer(offer) {
  const event = offer.event ?? backendEvents.get(offer.eventId);
  if (!event)
    throw new ApiError(
      "NOT_FOUND",
      "The event for this offer is no longer available.",
    );
  const booking = await apiRequest(
    `/api/waitlist/offers/${encodeURIComponent(offer.id)}/accept`,
    {
      method: "POST",
      body: {},
      csrf: true,
    },
  );
  return rememberBackendBooking(
    toCheckoutBooking(
      booking,
      event,
      event.tiers.find((tier) => tier.id === offer.tierId),
    ),
  );
}

export async function register(input) {
  const data = await apiRequest("/api/auth/signup", {
    method: "POST",
    body: input,
  });
  rememberCsrfToken(data?.csrfToken);
  return data.user;
}

export async function login(credentials) {
  const data = await apiRequest("/api/auth/login", {
    method: "POST",
    body: credentials,
  });
  rememberCsrfToken(data?.csrfToken);
  return data.user;
}

export async function recoverCsrfToken() {
  if (csrfRecoveryPromise) return csrfRecoveryPromise;
  csrfRecoveryPromise = apiRequest("/api/auth/csrf", { method: "POST" })
    .then((data) => rememberCsrfToken(data?.csrfToken))
    .finally(() => {
      csrfRecoveryPromise = undefined;
    });
  return csrfRecoveryPromise;
}

export async function getCurrentUser() {
  const data = await apiRequest("/api/auth/me");
  if (!data?.user) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "The server did not return the current user.",
    );
  }
  if (!csrfToken) await recoverCsrfToken();
  return data.user;
}

export async function listMyBookings() {
  return apiRequest("/api/bookings/mine");
}

export async function listMyTickets() {
  return apiRequest("/api/tickets/mine");
}

export async function checkInTicket(qrToken) {
  return apiRequest("/api/tickets/check-in", {
    method: "POST",
    body: { qrToken },
    csrf: true,
  });
}
export async function previewBookingCancellation(reference) {
  return apiRequest(
    `/api/bookings/${encodeURIComponent(reference)}/refund-preview`,
  );
}

export async function cancelBooking(reference) {
  return apiRequest(`/api/bookings/${encodeURIComponent(reference)}`, {
    method: "DELETE",
    csrf: true,
  });
}

export async function logout() {
  if (!csrfToken) await recoverCsrfToken();
  const data = await apiRequest("/api/auth/logout", {
    method: "POST",
    csrf: true,
  });
  csrfToken = undefined;
  return data;
}
