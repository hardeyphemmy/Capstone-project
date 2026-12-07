import { DomainError } from '../domain/errors.js';

const FORBIDDEN = Object.freeze({
  code: 'FORBIDDEN',
  message: 'You are not allowed to perform this action.',
});

export function requireRole(user, role) {
  if (
    !user
    || user.role !== role
    || typeof user.id !== 'string'
    || user.id.trim() === ''
  ) {
    throw new DomainError(FORBIDDEN.code, FORBIDDEN.message);
  }
  return user;
}

export function requireOwnership(user, ownerId) {
  if (typeof ownerId !== 'string' || ownerId !== user.id) {
    throw new DomainError(FORBIDDEN.code, FORBIDDEN.message);
  }
}
