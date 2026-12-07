import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { verifyPassword } from '../src/security/passwords.js';
import { SignupService } from '../src/services/signup-service.js';

function signupInput(overrides = {}) {
  return {
    role: 'attendee',
    fullName: 'Ada Obi',
    email: 'ada@example.com',
    password: 'Correct Horse 7!',
    ...overrides,
  };
}

test('attendee signup normalizes profile data, hashes the password and returns public data', async () => {
  const repository = new InMemoryRepository();
  const service = new SignupService(repository);
  const password = 'Correct Horse 7!';

  const user = await service.signup(signupInput({
    fullName: '  Ada Obi  ',
    email: '  ADA@EXAMPLE.COM ',
    password,
    id: 'attacker-user-id',
    userId: 'attacker-user-id',
    ownerId: 'attacker-owner-id',
    attendeeId: 'attacker-attendee-id',
    passwordHash: 'attacker-supplied-hash',
  }));
  const credentials = repository.findUserCredentialsByEmail('ada@example.com');

  assert.notEqual(user.id, 'attacker-user-id');
  assert.equal(user.fullName, 'Ada Obi');
  assert.equal(user.email, 'ada@example.com');
  assert.equal(user.role, 'attendee');
  assert.equal(user.organization, null);
  assert.deepEqual(
    Object.keys(user).sort(),
    ['createdAt', 'email', 'fullName', 'id', 'organization', 'role'],
  );
  assert.equal(Object.hasOwn(user, 'passwordHash'), false);
  assert.equal(Object.hasOwn(user, 'password_hash'), false);
  assert.notEqual(credentials.passwordHash, 'attacker-supplied-hash');
  assert.match(credentials.passwordHash, /^scrypt\$v1\$/);
  assert.equal(await verifyPassword(password, credentials.passwordHash), true);
  assert.equal(credentials.id, user.id);
  assert.equal(Object.hasOwn(credentials, 'ownerId'), false);
  assert.equal(Object.hasOwn(credentials, 'attendeeId'), false);
});

test('organizer signup requires and normalizes an organization name', async () => {
  const repository = new InMemoryRepository();
  const service = new SignupService(repository);
  const user = await service.signup(signupInput({
    role: 'organizer',
    organization: '  BuildHaus  ',
    email: 'organizer@example.com',
  }));

  assert.equal(user.role, 'organizer');
  assert.equal(user.organization, 'BuildHaus');
});

test('signup validates required fields and organizer organization', async () => {
  const service = new SignupService(new InMemoryRepository());
  const invalidInputs = [
    signupInput({ fullName: ' ' }),
    signupInput({ email: 'not-an-email' }),
    signupInput({ password: undefined }),
    signupInput({ password: 'short7' }),
    signupInput({ password: 'é'.repeat(513) }),
    signupInput({ role: 'organizer' }),
    signupInput({ role: 'organizer', organization: ' ' }),
  ];

  for (const input of invalidInputs) {
    await assert.rejects(service.signup(input), { code: 'VALIDATION' });
  }
});

test('signup rejects staff and unsupported roles', async () => {
  const service = new SignupService(new InMemoryRepository());

  for (const role of ['staff', 'admin', undefined]) {
    await assert.rejects(
      service.signup(signupInput({ role })),
      { code: 'VALIDATION' },
    );
  }
});

test('duplicate signup email uses the repository duplicate-email error', async () => {
  const service = new SignupService(new InMemoryRepository());
  await service.signup(signupInput());

  await assert.rejects(
    service.signup(signupInput({ email: ' ADA@EXAMPLE.COM ' })),
    { code: 'DUPLICATE_EMAIL' },
  );
});
