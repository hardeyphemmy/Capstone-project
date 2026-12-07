import { promisify } from 'node:util';
import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

const scrypt = promisify(scryptCallback);
const SALT_LENGTH = 16;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = Object.freeze({
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
});
const PARAMETERS = 'N=16384,r=8,p=1,keyLen=64';
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 1024;
const MAX_ENCODED_HASH_LENGTH = 160;

export function isValidPassword(password) {
  return typeof password === 'string'
    && password.length >= MIN_PASSWORD_LENGTH
    && Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;
}

function validatePassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('Password must be a string.');
  }
  if (!isValidPassword(password)) {
    throw new RangeError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters `
      + `and no more than ${MAX_PASSWORD_BYTES} UTF-8 bytes.`,
    );
  }
}

function decodeBase64Url(value, expectedLength) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length !== expectedLength
    || decoded.toString('base64url') !== value
  ) {
    return null;
  }
  return decoded;
}

function parsePasswordHash(encodedHash) {
  if (
    typeof encodedHash !== 'string'
    || encodedHash.length > MAX_ENCODED_HASH_LENGTH
  ) {
    return null;
  }
  const [algorithm, version, parameters, saltValue, keyValue, ...extra] = encodedHash.split('$');
  if (
    algorithm !== 'scrypt'
    || version !== 'v1'
    || parameters !== PARAMETERS
    || extra.length !== 0
  ) {
    return null;
  }

  const salt = decodeBase64Url(saltValue, SALT_LENGTH);
  const derivedKey = decodeBase64Url(keyValue, KEY_LENGTH);
  return salt && derivedKey ? { salt, derivedKey } : null;
}

export async function hashPassword(password) {
  validatePassword(password);
  const salt = randomBytes(SALT_LENGTH);
  const derivedKey = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return [
    'scrypt',
    'v1',
    PARAMETERS,
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password, encodedHash) {
  if (!isValidPassword(password)) return false;
  const parsedHash = parsePasswordHash(encodedHash);
  if (!parsedHash) return false;

  const derivedKey = await scrypt(password, parsedHash.salt, KEY_LENGTH, SCRYPT_OPTIONS);
  if (derivedKey.length !== parsedHash.derivedKey.length) return false;
  return timingSafeEqual(derivedKey, parsedHash.derivedKey);
}
