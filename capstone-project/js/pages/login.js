import { initLayout } from '../components/layout.js';
import { login, ApiError } from '../api.js';
import { validateLogin } from '../lib/validation.js';
import { showErrors, focusFirstError, setBusy, showFormMessage, bindPasswordToggle } from '../lib/forms.js';
import { $ } from '../lib/dom.js';

initLayout('');

const form = $('#login-form');
const message = $('#form-message');
const submit = $('#submit');
bindPasswordToggle($('#password'), $('#password-toggle'));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showFormMessage(message, '');
  const values = Object.fromEntries(new FormData(form));
  const errors = validateLogin(values);
  showErrors(form, errors);
  if (Object.keys(errors).length) {
    focusFirstError(form, errors);
    return;
  }

  setBusy(submit, true, 'Log in', 'Logging in…');
  try {
    await login({ email: values.email.trim(), password: values.password });
  } catch (error) {
    // Honest about the current state: the backend does not exist yet.
    const text = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
    showFormMessage(message, text, error.code === 'NOT_IMPLEMENTED' ? 'notice' : 'error');
  } finally {
    setBusy(submit, false, 'Log in', 'Logging in…');
  }
});
