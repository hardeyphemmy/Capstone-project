import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { hashPassword } from '../src/security/passwords.js';
import { LoginService } from '../src/services/login-service.js';

const PASSWORD = 'Correct Horse 7!';

async function addUser(repository, {
  role = 'attendee',
  email = 'ada@example.com',
  password = PASSWORD,
  passwordHash,
} = {}) {
  return repository.createUser({
    fullName: role === 'organizer' ? 'Ada Organizer' : 'Ada Attendee',
    email,
    passwordHash: passwordHash ?? await hashPassword(password),
    role,
    organization: role === 'organizer' ? 'BuildHaus' : undefined,
  });
}

function assertPublicUser(user) {
  assert.deepEqual(
    Object.keys(user).sort(),
    ['createdAt', 'email', 'fullName', 'id', 'organization', 'role'],
  );
  assert.equal(Object.hasOwn(user, 'passwordHash'), false);
  assert.equal(Object.hasOwn(user, 'password_hash'), false);
}

test('attendee login normalizes email and returns only public user data', async () => {
  const repository = new InMemoryRepository();
  const createdUser = await addUser(repository);
  const service = new LoginService(repository);

  const user = await service.login({
    email: '  ADA@EXAMPLE.COM ',
    password: PASSWORD,
  });

  assert.deepEqual(user, createdUser);
  assert.equal(user.role, 'attendee');
  assertPublicUser(user);
});

test('organizer login succeeds and returns only public user data', async () => {
  const repository = new InMemoryRepository();
  await addUser(repository, {
    role: 'organizer',
    email: 'organizer@example.com',
  });
  const service = new LoginService(repository);

  const user = await service.login({
    email: 'organizer@example.com',
    password: PASSWORD,
  });

  assert.equal(user.role, 'organizer');
  assert.equal(user.organization, 'BuildHaus');
  assertPublicUser(user);
});

test('unknown email, wrong password and malformed stored hashes use one generic error', async () => {
  const unknownService = new LoginService(new InMemoryRepository());

  const wrongPasswordRepository = new InMemoryRepository();
  await addUser(wrongPasswordRepository);
  const wrongPasswordService = new LoginService(wrongPasswordRepository);

  const malformedHashRepository = new InMemoryRepository();
  await addUser(malformedHashRepository, { passwordHash: 'unsupported-hash-format' });
  const malformedHashService = new LoginService(malformedHashRepository);

  const loginAttempts = [
    () => unknownService.login({ email: 'missing@example.com', password: PASSWORD }),
    () => wrongPasswordService.login({
      email: 'ada@example.com',
      password: 'Incorrect Horse 8!',
    }),
    () => malformedHashService.login({ email: 'ada@example.com', password: PASSWORD }),
  ];
  const results = [];

  for (const loginAttempt of loginAttempts) {
    await assert.rejects(loginAttempt(), (error) => {
      results.push({ code: error.code, message: error.message });
      return true;
    });
  }

  assert.deepEqual(results, [
    { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
    { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
    { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
  ]);
});

test('invalid email is rejected using user-domain validation', async () => {
  const service = new LoginService(new InMemoryRepository());

  await assert.rejects(
    service.login({ email: 'not-an-email', password: PASSWORD }),
    { code: 'VALIDATION' },
  );
});

test('invalid candidate password inputs use the generic authentication error', async () => {
  const repository = new InMemoryRepository();
  await addUser(repository);
  const service = new LoginService(repository);
  const passwords = [undefined, 12345678, 'short7', 'é'.repeat(513)];

  for (const password of passwords) {
    await assert.rejects(
      service.login({ email: 'ada@example.com', password }),
      {
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      },
    );
  }
});
