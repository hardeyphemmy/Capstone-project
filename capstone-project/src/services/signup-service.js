import { DomainError } from '../domain/errors.js';
import { prepareSignupProfile, toPublicUser } from '../domain/user.js';
import { hashPassword, isValidPassword } from '../security/passwords.js';

export class SignupService {
  constructor(repository) {
    this.repository = repository;
  }

  async signup(input = {}) {
    const profile = prepareSignupProfile(input);
    if (!isValidPassword(input.password)) {
      throw new DomainError(
        'VALIDATION',
        'Password must be at least 8 characters and no more than 1024 UTF-8 bytes.',
      );
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repository.createUser({
      ...profile,
      passwordHash,
    });
    return toPublicUser(user);
  }
}
