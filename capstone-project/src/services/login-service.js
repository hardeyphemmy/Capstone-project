import { DomainError } from '../domain/errors.js';
import { normalizeUserEmail, toPublicUser } from '../domain/user.js';
import { isValidPassword, verifyPassword } from '../security/passwords.js';

const INVALID_CREDENTIALS = Object.freeze({
  code: 'INVALID_CREDENTIALS',
  message: 'Invalid email or password.',
});

export class LoginService {
  constructor(repository) {
    this.repository = repository;
  }

  async login(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new DomainError('VALIDATION', 'Login credentials must be an object.');
    }

    const email = normalizeUserEmail(input.email);
    if (!isValidPassword(input.password)) {
      throw new DomainError(INVALID_CREDENTIALS.code, INVALID_CREDENTIALS.message);
    }

    const credentials = this.repository.findUserCredentialsByEmail(email);
    if (!credentials || !(await verifyPassword(input.password, credentials.passwordHash))) {
      throw new DomainError(INVALID_CREDENTIALS.code, INVALID_CREDENTIALS.message);
    }

    return toPublicUser(credentials);
  }
}
