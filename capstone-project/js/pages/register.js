import { initLayout } from "../components/layout.js";
import { register, ApiError } from "../api.js";
import {
  validateRegister,
  passwordStrength,
  ROLES,
} from "../lib/validation.js";
import {
  showErrors,
  focusFirstError,
  setBusy,
  showFormMessage,
  bindPasswordToggle,
} from "../lib/forms.js";
import { el, $, mount } from "../lib/dom.js";

initLayout("");

const form = $("#register-form");
const message = $("#form-message");
const submit = $("#submit");
const orgField = $("#organization-field");
const roleInfo = $("#role-info");
let submitting = false;

const password = $("#password");
const strengthText = $("#password-strength-text");
const strengthBars = [...document.querySelectorAll(".password-strength span")];

bindPasswordToggle(password, $("#password-toggle"));
bindPasswordToggle($("#confirmPassword"), $("#confirm-password-toggle"));

password.addEventListener("input", () => {
  const strength = passwordStrength(password.value);
  strengthText.textContent = strength.label;
  strengthBars.forEach((bar, index) => {
    bar.classList.toggle("is-active", index < strength.score);
    bar.dataset.level = strength.label.toLowerCase();
  });
});
function currentRole() {
  return form.querySelector('input[name="role"]:checked')?.value ?? "";
}

// ----- Role-aware onboarding -----
function renderRoleOptions() {
  const requested = new URLSearchParams(location.search).get("role");
  const options = Object.entries(ROLES).map(([value, role]) =>
    el(
      "label",
      { class: "role-option" },
      el("input", {
        type: "radio",
        name: "role",
        value,
        checked: value === requested,
      }),
      el(
        "span",
        { class: "role-option__card" },
        el("span", { class: "role-option__title", text: role.label }),
        el("span", { class: "role-option__tagline", text: role.tagline }),
      ),
    ),
  );
  mount($("#role-options"), options);
}

function syncRole() {
  const key = currentRole();
  const role = ROLES[key];
  orgField.hidden = key !== "organizer";
  if (!role) {
    mount(roleInfo);
    return;
  }
  mount(
    roleInfo,
    el("strong", {
      text: `As ${/^[aeiou]/i.test(role.label) ? "an" : "a"} ${role.label.toLowerCase()} you can:`,
    }),
    el(
      "ul",
      {},
      role.abilities.map((text) => el("li", { text })),
    ),
  );
}

renderRoleOptions();
syncRole();
form.addEventListener("change", (event) => {
  if (event.target.name === "role") syncRole();
});

// ----- Submit -----
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  showFormMessage(message, "");
  const data = new FormData(form);
  const values = {
    ...Object.fromEntries(data),
    role: currentRole(),
    terms: data.has("terms"),
  };
  const errors = validateRegister(values);
  showErrors(form, errors);
  if (Object.keys(errors).length) {
    focusFirstError(form, errors);
    return;
  }

  submitting = true;
  setBusy(submit, true, "Create account", "Creating account…");
  try {
    await register({
      role: values.role,
      fullName: values.fullName.trim(),
      email: values.email.trim(),
      organization: values.organization?.trim(),
      password: values.password,
    });
    window.location.assign("/index.html");
  } catch (error) {
    const text =
      error instanceof ApiError
        ? error.message
        : "Something went wrong. Please try again.";
    showFormMessage(message, text, "error");
  } finally {
    submitting = false;
    setBusy(submit, false, "Create account", "Creating account…");
  }
});
