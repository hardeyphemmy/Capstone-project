import { randomBytes, randomUUID } from 'node:crypto';
import { BookingReferenceLookup } from '../domain/booking-reference-lookup.js';
import { DomainError } from '../domain/errors.js';
import { releaseTickets, reserveTickets } from '../domain/inventory.js';
import { normalizeUserEmail, prepareNewUser, toPublicUser } from '../domain/user.js';
import { normalizeSessionTimestamp, prepareNewSession } from '../domain/session.js';

export class InMemoryRepository {
  #events = new Map();
  #bookings = new BookingReferenceLookup();
  #users = new Map();
  #userIdsByEmail = new Map();
  #sessions = new Map();

  transaction(work) {
    return work();
  }

  createUser(input) {
    const userInput = prepareNewUser(input);
    if (this.#userIdsByEmail.has(userInput.email)) {
      throw new DomainError('DUPLICATE_EMAIL', 'An account already exists for that email.');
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
      throw new DomainError('USER_NOT_FOUND', 'Session user was not found.');
    }

    const session = {
      id: randomBytes(32).toString('base64url'),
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
    if (typeof csrfTokenHash !== 'string' || !/^[a-f\d]{64}$/.test(csrfTokenHash)) {
      throw new DomainError('VALIDATION', 'A valid CSRF token hash is required.');
    }
    const nowTime = Date.parse(now);
    if (!Number.isFinite(nowTime)) {
      throw new DomainError('VALIDATION', 'A valid session timestamp is required.');
    }

    const session = this.#sessions.get(sessionId);
    const expiresAt = Date.parse(session?.expiresAt);
    if (
      !session
      || session.revokedAt !== null
      || !Number.isFinite(expiresAt)
      || expiresAt <= nowTime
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
      const timestamp = normalizeSessionTimestamp(revokedAt, 'revocation time');
      if (Date.parse(timestamp) < Date.parse(session.createdAt)) {
        throw new DomainError('VALIDATION', 'Session revocation cannot predate its creation.');
      }
      session.revokedAt = timestamp;
    }
    return { ...session };
  }

  addEvent(event) {
    if (this.#events.has(event.id)) {
      throw new DomainError('DUPLICATE_EVENT', 'Event IDs must be unique.');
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
    return this.#bookings.values()
      .filter((booking) => booking.attendeeId === attendeeId);
  }

  saveEvent(event) {
    if (!this.#events.has(event.id)) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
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
      throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
    }
    return booking;
  }

  reserveInventory(_event, tier, quantity) {
    return reserveTickets(tier, quantity);
  }

  releaseInventory(_event, tier, quantity) {
    return releaseTickets(tier, quantity);
  }
}
