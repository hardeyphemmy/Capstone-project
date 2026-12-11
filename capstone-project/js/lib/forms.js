// Shared form helpers: show/clear field errors accessibly.
import { $ } from './dom.js';

/** Marks each field invalid and links its error message with aria-describedby. */
export function showErrors(form, errors) {
  for (const input of form.querySelectorAll('[data-field]')) {
    const name = input.dataset.field;
    const wrapper = input.closest('.field');
    const message = $(`#err-${name}`, form);
    const text = errors[name] ?? '';
    wrapper?.classList.toggle('has-error', Boolean(text));
    if (message) message.textContent = text;
    if (text) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `err-${name}`);
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }
}

/** Moves focus to the first invalid control so keyboard users land on the problem. */
export function focusFirstError(form, errors) {
  const first = [...form.querySelectorAll('[data-field]')].find((input) => errors[input.dataset.field]);
  first?.focus();
}

export function setBusy(button, busy, idleText, busyText) {
  button.disabled = busy;
  button.textContent = busy ? busyText : idleText;
}

export function showFormMessage(target, text, kind = 'notice') {
  target.replaceChildren();
  if (!text) return;
  const box = document.createElement('div');
  box.className = kind === 'error' ? 'notice notice--error' : 'notice';
  box.textContent = text;
  target.append(box);
}

export function bindPasswordToggle(input, button) {
  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Hide' : 'Show';
    button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
  });
}
