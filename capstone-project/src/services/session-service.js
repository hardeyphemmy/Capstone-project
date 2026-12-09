import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { toPublicUser } from '../domain/user.js';

const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INVALID_SESSION = Object.freeze({
  code: 'INVALID_SESSION',
  message: 'Session is invalid or no longer active.',
});
const INVALID_CSRF_TOKEN = Object.freeze({
  code: 'INVALID_CSRF_TOKEN',
  message: 'CSRF token is invalid.',
});

function isValidToken(value) {
  if (typeof value !== 'string' || !TOKEN_PATTERN.test(value)) return false;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === TOKEN_BYTES && decoded.toString('base64url') === value;
}

function csrfTokenHash(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function invalidSession() {
  return new DomainError(INVALID_SESSION.code, INVALID_SESSION.message);
}

function invalidCsrfToken() {
  return new DomainError(INVALID_CSRF_TOKEN.code, INVALID_CSRF_TOKEN.message);
}

export class SessionService {
  constructor(repository, { clock = () => new Date() } = {}) {
    if (typeof clock !== 'function') {
      throw new TypeError('Session clock must be a function.');
    }
    this.repository = repository;
    this.clock = clock;
  }

  #now() {
    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new TypeError('Session clock must return a valid Date.');
    }
    return now;
  }

  #requireActiveSession(sessionId) {
    if (!isValidToken(sessionId)) throw invalidSession();

    const session = this.repository.findSessionById(sessionId);
    if (!session || session.revokedAt !== null) throw invalidSession();

    const expiryTime = Date.parse(session.expiresAt);
    if (!Number.isFinite(expiryTime) || expiryTime <= this.#now().getTime()) {
      throw invalidSession();
    }

    const user = this.repository.findUserById(session.userId);
    if (!user) throw invalidSession();
    return { session, user };
  }

  createSession(userId) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'A session user ID is required.');
    }

    const now = this.#now();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString();
    const csrfToken = randomBytes(TOKEN_BYTES).toString('base64url');
    const session = this.repository.createSession({
      userId,
      createdAt,
      expiresAt,
      csrfTokenHash: csrfTokenHash(csrfToken),
    });

    return {
      sessionId: session.id,
      csrfToken,
      expiresAt: session.expiresAt,
    };
  }

  validateSession(sessionId) {
    const { session, user } = this.#requireActiveSession(sessionId);
    return {
      user: toPublicUser(user),
      session: {
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      },
    };
  }

  rotateCsrfToken(sessionId) {
    this.#requireActiveSession(sessionId);
    const csrfToken = randomBytes(TOKEN_BYTES).toString('base64url');
    const updatedSession = this.repository.rotateSessionCsrfTokenHash(
      sessionId,
      csrfTokenHash(csrfToken),
      this.#now().toISOString(),
    );
    if (!updatedSession) throw invalidSession();
    return { csrfToken };
  }

  verifyCsrfToken(sessionId, token) {
    const { session } = this.#requireActiveSession(sessionId);
    if (!isValidToken(token) || !/^[a-f\d]{64}$/.test(session.csrfTokenHash ?? '')) {
      throw invalidCsrfToken();
    }

    const presentedHash = Buffer.from(csrfTokenHash(token), 'hex');
    const storedHash = Buffer.from(session.csrfTokenHash, 'hex');
    if (presentedHash.length !== storedHash.length || !timingSafeEqual(presentedHash, storedHash)) {
      throw invalidCsrfToken();
    }
    return true;
  }

  revokeSession(sessionId) {
    if (!isValidToken(sessionId)) throw invalidSession();
    const session = this.repository.revokeSession(sessionId, this.#now().toISOString());
    if (!session) throw invalidSession();
    return { revokedAt: session.revokedAt };
  }
}
