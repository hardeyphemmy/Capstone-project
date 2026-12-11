import { randomBytes, randomUUID } from "node:crypto";
import { BookingReferenceLookup } from "../domain/booking-reference-lookup.js";
import { DomainError } from "../domain/errors.js";
import { releaseTickets, reserveTickets } from "../domain/inventory.js";
import {
  normalizeUserEmail,
  prepareNewUser,
  toPublicUser,
} from "../domain/user.js";
import {
  normalizeSessionTimestamp,
  prepareNewSession,
} from "../domain/session.js";

const ASYNC_FUNCTION_PROTOTYPE = Object.getPrototypeOf(async function () {});

function captureValue(value, seen = new WeakMap()) {
  if (!value || typeof value !== "object") return { type: "value", value };
  if (seen.has(value)) return { type: "reference", node: seen.get(value) };

  const node = {
    type: Array.isArray(value) ? "array" : "object",
    original: value,
    properties: [],
  };
  seen.set(value, node);
  node.properties = Reflect.ownKeys(value).map((key) => [
    key,
    captureValue(value[key], seen),
  ]);
  return { type: "node", node };
}

function restoreValue(snapshot, restoring = new Set()) {
  if (snapshot.type === "value") return snapshot.value;
  const node = snapshot.type === "reference" ? snapshot.node : snapshot.node;
  const original = node.original;
  if (restoring.has(node)) return original;
  restoring.add(node);

  const retainedKeys = new Set(node.properties.map(([key]) => key));
  for (const key of Reflect.ownKeys(original)) {
    if (!retainedKeys.has(key)) {
      const descriptor = Object.getOwnPropertyDescriptor(original, key);
      if (descriptor?.configurable) delete original[key];
    }
  }

  if (Array.isArray(original)) {
    const length = node.properties.find(([key]) => key === "length")?.[1].value;
    if (Number.isSafeInteger(length)) original.length = length;
  }
  for (const [key, value] of node.properties) {
    if (key === "length" && Array.isArray(original)) continue;
    const restored = restoreValue(value, restoring);
    const descriptor = Object.getOwnPropertyDescriptor(original, key);
    if (descriptor?.writable || descriptor?.set) original[key] = restored;
    else if (!descriptor)
      Object.defineProperty(original, key, {
        value: restored,
        writable: true,
        enumerable: true,
        configurable: true,
      });
  }
  restoring.delete(node);
  return original;
}

function snapshotMap(map) {
  return [...map.entries()].map(([key, value]) => [key, captureValue(value)]);
}

function restoreMap(map, snapshot) {
  map.clear();
  for (const [key, value] of snapshot) {
    const original = restoreValue(value);
    map.set(key, original);
  }
}

export class InMemoryRepository {
  #events = new Map();
  #bookings = new BookingReferenceLookup();
  #users = new Map();
  #userIdsByEmail = new Map();
  #sessions = new Map();
  #waitlistEntries = new Map();
  #waitlistOffers = new Map();
  #tickets = new Map();
  transaction(work) {
    if (typeof work !== "function")
      throw new TypeError("A transaction callback is required.");
    if (Object.getPrototypeOf(work) === ASYNC_FUNCTION_PROTOTYPE) {
      throw new TypeError(
        "InMemoryRepository.transaction accepts synchronous callbacks only.",
      );
    }

    const snapshot = {
      events: snapshotMap(this.#events),
      bookings: this.#bookings
        .values()
        .map((booking) => [booking, captureValue(booking)]),
      users: snapshotMap(this.#users),
      userIdsByEmail: [...this.#userIdsByEmail.entries()],
      sessions: snapshotMap(this.#sessions),
      waitlistEntries: snapshotMap(this.#waitlistEntries),
      waitlistOffers: snapshotMap(this.#waitlistOffers),
      tickets: snapshotMap(this.#tickets),
    };
    try {
      const result = work();
      if (result && typeof result.then === "function") {
        throw new TypeError(
          "In-memory transaction callbacks must be synchronous.",
        );
      }
      return result;
    } catch (error) {
      restoreMap(this.#events, snapshot.events);
      for (const [booking, value] of snapshot.bookings) restoreValue(value);
      this.#bookings.restore(snapshot.bookings.map(([booking]) => booking));
      restoreMap(this.#users, snapshot.users);
      this.#userIdsByEmail.clear();
      for (const [email, id] of snapshot.userIdsByEmail)
        this.#userIdsByEmail.set(email, id);
      restoreMap(this.#sessions, snapshot.sessions);
      restoreMap(this.#waitlistEntries, snapshot.waitlistEntries);
      restoreMap(this.#waitlistOffers, snapshot.waitlistOffers);
      restoreMap(this.#tickets, snapshot.tickets);
      throw error;
    }
  }

  createUser(input) {
    const userInput = prepareNewUser(input);
    if (this.#userIdsByEmail.has(userInput.email)) {
      throw new DomainError(
        "DUPLICATE_EMAIL",
        "An account already exists for that email.",
      );
    }

    const user = {
      id: randomUUID(),
      ...userInput,
      createdAt: new Date().toISOString(),
    };
    this.#users.set(user.id, user);
    this.#userIdsByEmail.set(user.email, user.id);
    return toPublicUser(user);
  }

  findUserByEmail(email) {
    const normalizedEmail = normalizeUserEmail(email);
    const userId = this.#userIdsByEmail.get(normalizedEmail);
    return toPublicUser(this.#users.get(userId));
  }

  findUserCredentialsByEmail(email) {
    const normalizedEmail = normalizeUserEmail(email);
    const userId = this.#userIdsByEmail.get(normalizedEmail);
    const user = this.#users.get(userId);
    return user ? { ...user } : undefined;
  }

  findUserById(userId) {
    return toPublicUser(this.#users.get(userId));
  }

  createSession(input) {
    const sessionInput = prepareNewSession(input);
    if (!this.#users.has(sessionInput.userId)) {
      throw new DomainError("USER_NOT_FOUND", "Session user was not found.");
    }

    const session = {
      id: randomBytes(32).toString("base64url"),
      ...sessionInput,
      revokedAt: null,
    };
    this.#sessions.set(session.id, session);
    return { ...session };
  }

  findSessionById(sessionId) {
    const session = this.#sessions.get(sessionId);
    return session ? { ...session } : undefined;
  }

  rotateSessionCsrfTokenHash(sessionId, csrfTokenHash, now) {
    if (
      typeof csrfTokenHash !== "string" ||
      !/^[a-f\d]{64}$/.test(csrfTokenHash)
    ) {
      throw new DomainError(
        "VALIDATION",
        "A valid CSRF token hash is required.",
      );
    }
    const nowTime = Date.parse(now);
    if (!Number.isFinite(nowTime)) {
      throw new DomainError(
        "VALIDATION",
        "A valid session timestamp is required.",
      );
    }

    const session = this.#sessions.get(sessionId);
    const expiresAt = Date.parse(session?.expiresAt);
    if (
      !session ||
      session.revokedAt !== null ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= nowTime
    ) {
      return undefined;
    }
    session.csrfTokenHash = csrfTokenHash;
    return { ...session };
  }

  revokeSession(sessionId, revokedAt = new Date().toISOString()) {
    const session = this.#sessions.get(sessionId);
    if (!session) return undefined;
    if (session.revokedAt === null) {
      const timestamp = normalizeSessionTimestamp(revokedAt, "revocation time");
      if (Date.parse(timestamp) < Date.parse(session.createdAt)) {
        throw new DomainError(
          "VALIDATION",
          "Session revocation cannot predate its creation.",
        );
      }
      session.revokedAt = timestamp;
    }
    return { ...session };
  }

  addEvent(event) {
    if (this.#events.has(event.id)) {
      throw new DomainError("DUPLICATE_EVENT", "Event IDs must be unique.");
    }
    event.ownerId ??= null;
    this.#events.set(event.id, event);
    return event;
  }

  getEvent(eventId) {
    return this.#events.get(eventId);
  }

  listEvents() {
    return [...this.#events.values()];
  }

  listBookingsByAttendee(attendeeId) {
    return this.#bookings
      .values()
      .filter((booking) => booking.attendeeId === attendeeId);
  }

  listExpiredPendingBookings(now) {
    return this.#bookings
      .values()
      .filter(
        (booking) =>
          booking.status === "pending" &&
          booking.expiresAt !== null &&
          booking.expiresAt !== undefined &&
          Date.parse(booking.expiresAt) <= now,
      );
  }

  saveEvent(event) {
    if (!this.#events.has(event.id)) {
      throw new DomainError("NOT_FOUND", "Event not found.");
    }
    this.#events.set(event.id, event);
    return event;
  }

  getBooking(reference) {
    return this.#bookings.get(reference);
  }

  getBookingReferenceLookup() {
    return this.#bookings;
  }

  saveBooking(booking) {
    if (this.#bookings.get(booking.reference) !== booking) {
      throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
    }
    return booking;
  }

  addTicket(ticket) {
    if (this.#tickets.has(ticket.id)) {
      throw new DomainError("DUPLICATE_TICKET", "Ticket ID must be unique.");
    }
    this.#tickets.set(ticket.id, ticket);
    return ticket;
  }

  getTicket(id) {
    return this.#tickets.get(id);
  }

  listTicketsByBooking(bookingReference) {
    return [...this.#tickets.values()].filter(
      (ticket) => ticket.bookingReference === bookingReference,
    );
  }

  listTicketsByAttendee(attendeeId) {
    return [...this.#tickets.values()].filter(
      (ticket) => ticket.attendeeId === attendeeId,
    );
  }

  saveTicket(ticket) {
    if (this.#tickets.get(ticket.id) !== ticket) {
      throw new DomainError("TICKET_NOT_FOUND", "Ticket not found.");
    }
    return ticket;
  }

  reserveInventory(_event, tier, quantity) {
    return reserveTickets(tier, quantity);
  }

  releaseInventory(_event, tier, quantity) {
    return releaseTickets(tier, quantity);
  }

  nextWaitlistPosition(eventId, tierId) {
    return (
      this.listWaitlistEntries(eventId, tierId).reduce(
        (maximum, entry) => Math.max(maximum, entry.position),
        0,
      ) + 1
    );
  }

  addWaitlistEntry(entry) {
    if (
      [...this.#waitlistEntries.values()].some(
        (candidate) =>
          candidate.eventId === entry.eventId &&
          candidate.tierId === entry.tierId &&
          candidate.attendeeId === entry.attendeeId &&
          ["waiting", "offered"].includes(candidate.status),
      )
    ) {
      throw new DomainError(
        "DUPLICATE_WAITLIST_ENTRY",
        "You already have an active waitlist entry for this ticket tier.",
      );
    }
    this.#waitlistEntries.set(entry.id, entry);
    return entry;
  }

  getWaitlistEntry(id) {
    return this.#waitlistEntries.get(id);
  }

  listWaitlistEntries(eventId, tierId, status = undefined) {
    return [...this.#waitlistEntries.values()]
      .filter(
        (entry) =>
          entry.eventId === eventId &&
          entry.tierId === tierId &&
          (status === undefined || entry.status === status),
      )
      .sort(
        (left, right) =>
          left.position - right.position ||
          left.queuedAt.localeCompare(right.queuedAt) ||
          left.id.localeCompare(right.id),
      );
  }

  saveWaitlistEntry(entry) {
    if (this.#waitlistEntries.get(entry.id) !== entry) {
      throw new DomainError("NOT_FOUND", "Waitlist entry not found.");
    }
    return entry;
  }

  addWaitlistOffer(offer) {
    this.#waitlistOffers.set(offer.id, offer);
    return offer;
  }

  getWaitlistOffer(id) {
    return this.#waitlistOffers.get(id);
  }

  saveWaitlistOffer(offer) {
    if (this.#waitlistOffers.get(offer.id) !== offer) {
      throw new DomainError("NOT_FOUND", "Waitlist offer not found.");
    }
    return offer;
  }

  listActiveWaitlistOffers(attendeeId, now) {
    return [...this.#waitlistOffers.values()]
      .filter(
        (offer) =>
          offer.attendeeId === attendeeId &&
          offer.status === "active" &&
          Date.parse(offer.expiresAt) > now,
      )
      .sort(
        (left, right) =>
          left.offeredAt.localeCompare(right.offeredAt) ||
          left.id.localeCompare(right.id),
      );
  }

  listExpiredWaitlistOffers(now) {
    return [...this.#waitlistOffers.values()]
      .filter(
        (offer) =>
          offer.status === "active" && Date.parse(offer.expiresAt) <= now,
      )
      .sort(
        (left, right) =>
          left.expiresAt.localeCompare(right.expiresAt) ||
          left.id.localeCompare(right.id),
      );
  }
}
