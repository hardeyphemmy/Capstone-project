
import { initLayout } from "../components/layout.js";
import { ApiError, getCurrentUser, checkInTicket } from "../api.js";
import { $, el, mount } from "../lib/dom.js";

initLayout("check-in");

const message = $("#check-in-message");
const form = $("#check-in-form");
const tokenInput = $("#qr-token");
const result = $("#check-in-result");

async function initialize() {
  try {
    const user = await getCurrentUser();

    if (!user || user.role !== "staff") {
      form.hidden = true;
      message.textContent = "Staff access only. Please sign in with a staff account.";
      return;
    }

    message.textContent = "Staff access verified. Enter a ticket QR token.";
  } catch {
    form.hidden = true;
    message.textContent = "Please sign in with your staff account.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const qrToken = tokenInput.value.trim();
  if (!qrToken) return;

  const button = form.querySelector("button");
  button.disabled = true;
  result.textContent = "";

  try {
    const ticket = await checkInTicket(qrToken);

    mount(result, el("div", { class: "check-in__success" },
      el("h2", { text: "Ticket accepted" }),
      el("p", { text: `Booking: ${ticket.bookingReference}` }),
      el("p", { text: `Ticket status: ${ticket.status}` }),
      el("p", { text: `Checked in: ${ticket.checkedInAt || "Confirmed"}` }),
    ));

    tokenInput.value = "";
    message.textContent = "Check-in successful.";
  } catch (error) {
    message.textContent = error instanceof ApiError
      ? error.message
      : "Check-in failed. Please try again.";

    mount(result, el("p", { class: "check-in__error", text: message.textContent }));
  } finally {
    button.disabled = false;
  }
});

initialize();
