import { DomainError } from './errors.js';

export const USER_ROLES = Object.freeze(['attendee', 'organizer', 'staff']);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeUserEmail(value) {
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', 'A valid email address is required.');
  }

  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new DomainError('VALIDATION', 'A valid email address is required.');
  }
  return email;
}

export function prepareNewUser(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'User details must be an object.');
  }

  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  if (fullName.length < 2 || fullName.length > 120) {
    throw new DomainError('VALIDATION', 'Full name must be between 2 and 120 characters.');
  }

  if (
    typeof input.passwordHash !== 'string'
    || input.passwordHash.trim() === ''
    || input.passwordHash.length > 512
  ) {
    throw new DomainError('VALIDATION', 'A password hash is required.');
  }
  if (!USER_ROLES.includes(input.role)) {
    throw new DomainError('VALIDATION', 'A supported user role is required.');
  }

  let organization = null;
  if (input.organization !== undefined && input.organization !== null) {
    if (typeof input.organization !== 'string') {
      throw new DomainError('VALIDATION', 'Organization must be text.');
    }
    organization = input.organization.trim() || null;
    if (organization && organization.length > 160) {
      throw new DomainError('VALIDATION', 'Organization must be at most 160 characters.');
    }
  }
  if (input.role === 'organizer' && !organization) {
    throw new DomainError('VALIDATION', 'Organizer accounts require an organization name.');
  }

  return {
    fullName,
    email: normalizeUserEmail(input.email),
    passwordHash: input.passwordHash,
    role: input.role,
    organization,
  };
}

export function toPublicUser(user) {
  if (!user) return undefined;
  return {
    id: user.id,
    fullName: user.fullName ?? user.full_name ?? null,
    email: user.email,
    organization: user.organization ?? null,
    role: user.role,
    createdAt: user.createdAt ?? user.created_at,
  };
}
