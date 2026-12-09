import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SessionService } from '../src/services/session-service.js';

const START_TIME = '2027-03-10T12:00:00.000Z';

function addUser(repository) {
  return repository.createUser({
    fullName: 'Ada Obi',
    email: 'ada@example.com',
    passwordHash: 'stored-password-hash',
    role: 'attendee',
  });
}

function makeClock() {
  let time = new Date(START_TIME);
  return {
    clock: () => new Date(time),
    setTime: (value) => {
      time = new Date(value);
    },
  };
}

function assertInvalidSession(action) {
  assert.throws(action, {
    code: 'INVALID_SESSION',
    message: 'Session is invalid or no longer active.',
  });
}

function assertInvalidCsrfToken(action) {
  assert.throws(action, {
    code: 'INVALID_CSRF_TOKEN',
    message: 'CSRF token is invalid.',
  });
}

test('session creation returns a 12-hour expiry and stores only the CSRF hash', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const { clock } = makeClock();
  const service = new SessionService(repository, { clock });

  const created = service.createSession(user.id);
  const stored = repository.findSessionById(created.sessionId);
  const expectedExpiry = new Date(Date.parse(START_TIME) + 12 * 60 * 60 * 1000).toISOString();

  assert.match(created.sessionId, /^[A-Za-z0-9_-]{43}$/);
  assert.match(created.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(Object.keys(created).sort(), ['csrfToken', 'expiresAt', 'sessionId']);
  assert.equal(created.expiresAt, expectedExpiry);
  assert.equal(stored.createdAt, START_TIME);
  assert.equal(stored.expiresAt, expectedExpiry);
  assert.equal(
    stored.csrfTokenHash,
    createHash('sha256').update(created.csrfToken).digest('hex'),
  );
  assert.notEqual(stored.csrfTokenHash, created.csrfToken);
  assert.equal(Object.values(stored).includes(created.csrfToken), false);
  assert.equal(Object.hasOwn(stored, 'csrfToken'), false);
});

test('valid session validation returns its public user and safe session information', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const { clock } = makeClock();
  const service = new SessionService(repository, { clock });
  const created = service.createSession(user.id);

  const validated = service.validateSession(created.sessionId);

  assert.deepEqual(validated.user, user);
  assert.deepEqual(validated.session, {
    createdAt: START_TIME,
    expiresAt: created.expiresAt,
  });
  assert.equal(Object.hasOwn(validated.session, 'id'), false);
  assert.equal(Object.hasOwn(validated.session, 'csrfTokenHash'), false);
  assert.equal(Object.hasOwn(validated.session, 'csrfToken'), false);
  assert.equal(Object.hasOwn(validated.user, 'passwordHash'), false);
});

test('unknown and malformed session IDs are rejected consistently', () => {
  const repository = new InMemoryRepository();
  const service = new SessionService(repository);

  assertInvalidSession(() => service.validateSession('malformed'));
  assertInvalidSession(() => service.validateSession(randomBytes(32).toString('base64url')));
});

test('expired and revoked sessions cannot be validated', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const clock = makeClock();
  const service = new SessionService(repository, { clock: clock.clock });
  const expiringSession = service.createSession(user.id);

  clock.setTime(expiringSession.expiresAt);
  assertInvalidSession(() => service.validateSession(expiringSession.sessionId));

  clock.setTime(START_TIME);
  const revokedSession = service.createSession(user.id);
  service.revokeSession(revokedSession.sessionId);
  assertInvalidSession(() => service.validateSession(revokedSession.sessionId));
});

test('session validation rejects sessions whose user no longer exists', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const sessionService = new SessionService(repository);
  const created = sessionService.createSession(user.id);
  const missingUserRepository = {
    findSessionById: repository.findSessionById.bind(repository),
    findUserById: () => undefined,
  };
  const service = new SessionService(missingUserRepository);

  assertInvalidSession(() => service.validateSession(created.sessionId));
});

test('CSRF verification accepts the matching token and rejects invalid tokens', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const service = new SessionService(repository);
  const created = service.createSession(user.id);

  assert.equal(service.verifyCsrfToken(created.sessionId, created.csrfToken), true);
  assertInvalidCsrfToken(() => service.verifyCsrfToken(created.sessionId, undefined));
  assertInvalidCsrfToken(() => service.verifyCsrfToken(created.sessionId, 'malformed'));
  assertInvalidCsrfToken(() => (
    service.verifyCsrfToken(created.sessionId, randomBytes(32).toString('base64url'))
  ));
});

test('CSRF token rotation stores only the new hash and rejects the previous token', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const service = new SessionService(repository);
  const created = service.createSession(user.id);

  const rotated = service.rotateCsrfToken(created.sessionId);
  const stored = repository.findSessionById(created.sessionId);

  assert.match(rotated.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(rotated.csrfToken, created.csrfToken);
  assert.equal(
    stored.csrfTokenHash,
    createHash('sha256').update(rotated.csrfToken).digest('hex'),
  );
  assert.notEqual(stored.csrfTokenHash, created.csrfToken);
  assert.equal(service.verifyCsrfToken(created.sessionId, rotated.csrfToken), true);
  assertInvalidCsrfToken(() => service.verifyCsrfToken(created.sessionId, created.csrfToken));
});

test('concurrent CSRF rotations leave only the token matching the final stored hash valid', async () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const service = new SessionService(repository);
  const created = service.createSession(user.id);

  const rotations = await Promise.all(
    Array.from({ length: 5 }, () => Promise.resolve().then(
      () => service.rotateCsrfToken(created.sessionId),
    )),
  );
  const storedHash = repository.findSessionById(created.sessionId).csrfTokenHash;
  const activeTokens = rotations.filter(({ csrfToken }) => (
    createHash('sha256').update(csrfToken).digest('hex') === storedHash
  ));

  assert.equal(activeTokens.length, 1);
  assert.equal(service.verifyCsrfToken(created.sessionId, activeTokens[0].csrfToken), true);
  for (const { csrfToken } of rotations) {
    if (csrfToken !== activeTokens[0].csrfToken) {
      assertInvalidCsrfToken(() => service.verifyCsrfToken(created.sessionId, csrfToken));
    }
  }
});

test('session revocation is repeatable and does not expose session secrets', () => {
  const repository = new InMemoryRepository();
  const user = addUser(repository);
  const clock = makeClock();
  const service = new SessionService(repository, { clock: clock.clock });
  const created = service.createSession(user.id);

  const firstRevocation = service.revokeSession(created.sessionId);
  clock.setTime('2027-03-10T13:00:00.000Z');
  const repeatedRevocation = service.revokeSession(created.sessionId);

  assert.deepEqual(firstRevocation, { revokedAt: START_TIME });
  assert.deepEqual(repeatedRevocation, firstRevocation);
  assert.equal(repository.findSessionById(created.sessionId).revokedAt, START_TIME);
  assert.equal(Object.hasOwn(repeatedRevocation, 'sessionId'), false);
  assert.equal(Object.hasOwn(repeatedRevocation, 'csrfTokenHash'), false);
});
