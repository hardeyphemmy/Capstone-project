import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from '../src/security/passwords.js';

test('password hashes verify correct passwords and reject incorrect passwords', async () => {
  const password = 'Correct Horse 7!';
  const hash = await hashPassword(password);

  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('Different Horse 7!', hash), false);
});

test('password hashes use a new random salt for repeated passwords', async () => {
  const firstHash = await hashPassword('Correct Horse 7!');
  const secondHash = await hashPassword('Correct Horse 7!');

  assert.notEqual(firstHash, secondHash);
  assert.notEqual(firstHash.split('$')[3], secondHash.split('$')[3]);
});

test('malformed and unsupported password hash formats do not verify', async () => {
  const password = 'Correct Horse 7!';
  const validHash = await hashPassword(password);
  const parts = validHash.split('$');
  const malformedHashes = [
    '',
    'scrypt$v1',
    validHash.replace(parts[3], 'not*base64url'),
    validHash.replace(parts[4], 'short'),
    `${validHash}$extra`,
    `${validHash}${'x'.repeat(1000)}`,
  ];
  const unsupportedHashes = [
    validHash.replace('scrypt$v1$', 'argon2$v1$'),
    validHash.replace('scrypt$v1$', 'scrypt$v2$'),
    validHash.replace('N=16384', 'N=32768'),
  ];

  for (const hash of [...malformedHashes, ...unsupportedHashes]) {
    assert.equal(await verifyPassword(password, hash), false, hash);
  }
  assert.equal(await verifyPassword(password, null), false);
});

test('password input is validated without trimming or changing its value', async () => {
  const password = '  Correct Horse 7!  ';
  const hash = await hashPassword(password);

  assert.equal(hash.startsWith('scrypt$v1$N=16384,r=8,p=1,keyLen=64$'), true);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword(password.trim(), hash), false);

  await assert.rejects(hashPassword(12345678), TypeError);
  await assert.rejects(hashPassword('short7'), RangeError);
  await assert.rejects(hashPassword('é'.repeat(513)), RangeError);
});

test('verification returns false for invalid candidate password inputs', async () => {
  const hash = await hashPassword('Correct Horse 7!');

  assert.equal(await verifyPassword(12345678, hash), false);
  assert.equal(await verifyPassword('short7', hash), false);
  assert.equal(await verifyPassword('é'.repeat(513), hash), false);
});
