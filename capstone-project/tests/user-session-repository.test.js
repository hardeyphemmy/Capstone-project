import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';

const REPOSITORIES = [
  ['in-memory', () => new InMemoryRepository()],
  ['SQLite', (dbPath) => new SQLiteRepository({ dbPath })],
];

test('user and session repository methods behave consistently across adapters', async (t) => {
  for (const [name, createRepository] of REPOSITORIES) {
    await t.test(name, async (subtest) => {
      const directory = await mkdtemp(join(tmpdir(), 'ticketing-user-repository-'));
      const dbPath = join(directory, 'users.sqlite');
      const repository = createRepository(dbPath);
      try {
        const user = repository.createUser({
          fullName: 'Ada Obi',
          email: '  ADA@example.com ',
          passwordHash: 'stored-hash-not-plaintext',
          role: 'organizer',
          organization: 'BuildHaus',
        });
        assert.equal(user.email, 'ada@example.com');
        assert.equal(user.fullName, 'Ada Obi');
        assert.equal(user.organization, 'BuildHaus');
        assert.equal(user.role, 'organizer');
        assert.ok(Number.isFinite(Date.parse(user.createdAt)));
        assert.deepEqual(
          Object.keys(user).sort(),
          ['createdAt', 'email', 'fullName', 'id', 'organization', 'role'],
        );
        assert.equal(Object.hasOwn(user, 'passwordHash'), false);
        assert.equal(Object.hasOwn(user, 'password_hash'), false);
        assert.deepEqual(repository.findUserByEmail('ADA@example.com'), user);
        assert.deepEqual(repository.findUserById(user.id), user);
        assert.equal(repository.findUserById('missing-user'), undefined);
        assert.deepEqual(
          repository.findUserCredentialsByEmail(' ADA@EXAMPLE.COM '),
          {
            id: user.id,
            fullName: 'Ada Obi',
            email: 'ada@example.com',
            passwordHash: 'stored-hash-not-plaintext',
            organization: 'BuildHaus',
            role: 'organizer',
            createdAt: user.createdAt,
          },
        );
        assert.equal(
          repository.findUserCredentialsByEmail('unknown@example.com'),
          undefined,
        );
        assert.throws(
          () => repository.createUser({
            fullName: 'Another User',
            email: 'ada@example.com',
            passwordHash: 'another-hash',
            role: 'attendee',
          }),
          { code: 'DUPLICATE_EMAIL' },
        );
        assert.throws(
          () => repository.createUser({
            fullName: 'Staff User',
            email: 'staff@example.com',
            passwordHash: 'stored-hash',
            role: 'staff-member',
          }),
          { code: 'VALIDATION' },
        );
        assert.throws(
          () => repository.createUser({
            fullName: 'No Organization',
            email: 'organizer@example.com',
            passwordHash: 'stored-hash',
            role: 'organizer',
          }),
          { code: 'VALIDATION' },
        );

        const sessionInput = {
          userId: user.id,
          createdAt: '2027-01-01T00:00:00.000Z',
          expiresAt: '2027-01-02T00:00:00.000Z',
          csrfTokenHash: 'a'.repeat(64),
        };
        const session = repository.createSession(sessionInput);
        assert.match(session.id, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(session.userId, user.id);
        assert.equal(session.createdAt, sessionInput.createdAt);
        assert.equal(session.expiresAt, sessionInput.expiresAt);
        assert.equal(session.revokedAt, null);
        assert.equal(session.csrfTokenHash, sessionInput.csrfTokenHash);
        assert.deepEqual(repository.findSessionById(session.id), session);
        assert.equal(repository.findSessionById('missing-session'), undefined);

        const rotatedHash = 'c'.repeat(64);
        const rotatedSession = repository.rotateSessionCsrfTokenHash(
          session.id,
          rotatedHash,
          '2027-01-01T06:00:00.000Z',
        );
        assert.equal(rotatedSession.csrfTokenHash, rotatedHash);
        assert.equal(repository.findSessionById(session.id).csrfTokenHash, rotatedHash);
        assert.equal(
          repository.rotateSessionCsrfTokenHash(
            session.id,
            'd'.repeat(64),
            sessionInput.expiresAt,
          ),
          undefined,
        );
        assert.equal(repository.findSessionById(session.id).csrfTokenHash, rotatedHash);
        assert.equal(
          repository.rotateSessionCsrfTokenHash(
            'missing-session',
            'e'.repeat(64),
            '2027-01-01T06:00:00.000Z',
          ),
          undefined,
        );

        const revoked = repository.revokeSession(session.id, '2027-01-01T12:00:00.000Z');
        assert.equal(revoked.revokedAt, '2027-01-01T12:00:00.000Z');
        assert.equal(
          repository.rotateSessionCsrfTokenHash(
            session.id,
            'f'.repeat(64),
            '2027-01-01T12:00:00.000Z',
          ),
          undefined,
        );
        assert.equal(repository.findSessionById(session.id).csrfTokenHash, rotatedHash);
        assert.equal(
          repository.revokeSession(session.id, '2027-01-01T18:00:00.000Z').revokedAt,
          '2027-01-01T12:00:00.000Z',
        );
        assert.throws(
          () => repository.createSession({
            ...sessionInput,
            expiresAt: sessionInput.createdAt,
          }),
          { code: 'VALIDATION' },
        );
        assert.throws(
          () => repository.createSession({
            ...sessionInput,
            userId: 'missing-user',
          }),
          { code: 'USER_NOT_FOUND' },
        );
      } finally {
        repository.close?.();
        await rm(directory, { recursive: true, force: true });
      }
    });
  }
});

test('SQLite persists user and session records across repository reopen', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-session-persistence-'));
  const dbPath = join(directory, 'users.sqlite');
  t.after(() => rm(directory, { recursive: true, force: true }));

  const firstRepository = new SQLiteRepository({ dbPath });
  let user;
  let session;
  try {
    user = firstRepository.createUser({
      fullName: 'Grace Hopper',
      email: 'grace@example.com',
      passwordHash: 'stored-hash',
      role: 'attendee',
    });
    session = firstRepository.createSession({
      userId: user.id,
      expiresAt: '2030-01-01T00:00:00.000Z',
      csrfTokenHash: 'b'.repeat(64),
    });
  } finally {
    firstRepository.close();
  }

  const reopenedRepository = new SQLiteRepository({ dbPath });
  try {
    assert.deepEqual(reopenedRepository.findUserByEmail(user.email), user);
    assert.deepEqual(reopenedRepository.findSessionById(session.id), session);
  } finally {
    reopenedRepository.close();
  }
});
