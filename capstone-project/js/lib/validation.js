// Form validation rules. Each validator returns an object of
// { fieldName: 'message' } and an empty object means "valid".
// This is a convenience for the user: the server must repeat every check later.

export const ROLES = Object.freeze({
  attendee: {
    label: 'Attendee',
    tagline: 'Find events and book tickets',
    abilities: [
      'Browse and search published events',
      'Book tickets and pay (mock payment)',
      'Cancel bookings and join waitlists',
      'See your own tickets',
    ],
  },
  organizer: {
    label: 'Organizer',
    tagline: 'Create and sell out events',
    abilities: [
      'Create, edit and publish events',
      'Set up ticket tiers, prices and capacity',
      'See bookings for your own events only',
    ],
  },
  staff: {
    label: 'Staff',
    tagline: 'Check guests in at the door',
    abilities: [
      'Scan ticket QR codes at events you are assigned to',
      'Nothing else: staff accounts are deliberately limited',
    ],
  },
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const isValidEmail = (value) => EMAIL_PATTERN.test(String(value ?? '').trim());

export function validateLogin(values) {
  const errors = {};
  if (!String(values.email ?? '').trim()) errors.email = 'Enter your email address.';
  else if (!isValidEmail(values.email)) errors.email = 'Enter a valid email, like ada@example.com.';
  if (!values.password) errors.password = 'Enter your password.';
  return errors;
}

export function passwordProblems(password) {
  const problems = [];
  if (String(password ?? '').length < 8) problems.push('at least 8 characters');
  if (!/[A-Za-z]/.test(password ?? '')) problems.push('a letter');
  if (!/\d/.test(password ?? '')) problems.push('a number');
  return problems;
}

export function passwordStrength(password) {
  const value = String(password ?? '');
  if (!value) return { score: 0, label: 'Enter a password' };
  const score = [
    value.length >= 8,
    value.length >= 12,
    /[A-Za-z]/.test(value) && /\d/.test(value),
    /[a-z]/.test(value) && /[A-Z]/.test(value),
    /[^A-Za-z0-9]/.test(value),
  ].filter(Boolean).length;
  const label = score >= 4 ? 'Strong' : score >= 3 ? 'Good' : score >= 2 ? 'Fair' : 'Weak';
  return { score, label };
}

export function validateRegister(values) {
  const errors = {};
  if (!Object.hasOwn(ROLES, values.role)) errors.role = 'Choose how you will use the platform.';

  const name = String(values.fullName ?? '').trim();
  if (!name) errors.fullName = 'Enter your full name.';
  else if (name.length < 2) errors.fullName = 'Your name needs at least 2 characters.';

  if (!String(values.email ?? '').trim()) errors.email = 'Enter your email address.';
  else if (!isValidEmail(values.email)) errors.email = 'Enter a valid email, like ada@example.com.';

  const problems = passwordProblems(values.password);
  if (!values.password) errors.password = 'Create a password.';
  else if (problems.length) errors.password = `Your password needs ${problems.join(', ')}.`;

  if (!values.confirmPassword) errors.confirmPassword = 'Confirm your password.';
  else if (values.confirmPassword !== values.password) errors.confirmPassword = 'The passwords do not match.';

  if (values.role === 'organizer' && !String(values.organization ?? '').trim()) {
    errors.organization = 'Enter your organization or brand name.';
  }

  if (!values.terms) errors.terms = 'You need to accept the terms to continue.';
  return errors;
}
