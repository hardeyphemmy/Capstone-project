import { DomainError } from './errors.js';

const CSRF_TOKEN_HASH_PATTERN = /^[a-f\d]{64}$/;

export function normalizeSessionTimestamp(value, field) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new DomainError('VALIDATION', `Session ${field} must be a valid timestamp.`);
  }
  return new Date(value).toISOString();
}

export function prepareNewSession(input = {}) {
  if (
    !input
    || typeof input !== 'object'
    || typeof input.userId !== 'string'
    || input.userId.trim() === ''
  ) {
    throw new DomainError('VALIDATION', 'A session user ID is required.');
  }
  if (
    typeof input.csrfTokenHash !== 'string'
    || !CSRF_TOKEN_HASH_PATTERN.test(input.csrfTokenHash)
  ) {
    throw new DomainError('VALIDATION', 'A SHA-256 CSRF token hash is required.');
  }

  const createdAt = input.createdAt === undefined
    ? new Date().toISOString()
    : normalizeSessionTimestamp(input.createdAt, 'creation time');
  const expiresAt = normalizeSessionTimestamp(input.expiresAt, 'expiry time');
  if (Date.parse(expiresAt) <= Date.parse(createdAt)) {
    throw new DomainError('VALIDATION', 'Session expiry must be after its creation time.');
  }

  return {
    userId: input.userId,
    createdAt,
    expiresAt,
    csrfTokenHash: input.csrfTokenHash,
  };
}
