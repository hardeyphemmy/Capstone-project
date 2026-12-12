import { initLayout } from "../components/layout.js";
import {
  ApiError,
  cancelBooking,
  getCurrentUser,
  listEvents,
  listMyBookings,
  listMyTickets,
  previewBookingCancellation,
} from "../api.js";
import { formatTotal } from "../lib/format.js";
import { el, $, mount, announce } from "../lib/dom.js";

initLayout("tickets");

const message = $("#tickets-message");
const bookingList = $("#booking-list");
const dialog = $("#cancel-dialog");
const confirmButton = $("#cancel-confirm");
const cancelError = $("#cancel-error");

let activeBooking;
let activePreview;
let confirming = false;

function showMessage(text, kind = "") {
  message.className = `tickets__message${kind ? ` tickets__message--${kind}` : ""}`;
  message.textContent = text;
}

function formatDate(value) {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Event date unavailable"
    : new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function statusLabel(status) {
  return (
    {
      pending: "Awaiting payment",
      paid: "Confirmed",
      cancelled: "Cancelled",
      refunded: "Cancelled · refund recorded",
      expired: "Expired",
    }[status] ?? status
  );
}

function cancellationAllowed(booking) {
  if (booking.status === "paid") return true;
  if (booking.status !== "pending") return false;

  const expiry = Date.parse(booking.expiresAt);
  return !Number.isFinite(expiry) || expiry > Date.now();
}

function bookingRow(booking, eventById) {
  const event = eventById.get(booking.eventId);
  const title = event?.title ?? `Event ${booking.eventId}`;

  const tier = event?.tiers.find(
    (candidate) => candidate.id === booking.tierId,
  );

  const titleNode = event
    ? el("a", {
        href: `/pages/event.html?id=${encodeURIComponent(event.id)}`,
        text: title,
      })
    : el("span", { text: title });

  const details = [
    el("span", { text: `${booking.quantity} × ${tier?.name ?? "Ticket"}` }),
    el("span", { text: formatTotal(booking.totalPriceKobo) }),
    el("span", {
      text: formatDate(booking.eventStartsAt ?? event?.startsAt),
    }),
  ];

  const status = el("span", {
    class: `badge ${
      booking.status === "paid"
        ? "badge--accent"
        : booking.status === "pending"
          ? "badge--primary"
          : "badge--muted"
    }`,
    text: statusLabel(booking.status),
  });

  const actions = [];

  if (booking.status === "refunded") {
    actions.push(
      el("p", {
        class: "ticket-row__refund",
        text: `Refund recorded: ${formatTotal(booking.refundAmountKobo ?? 0)}`,
      }),
    );
  }

  if (cancellationAllowed(booking)) {
    actions.push(
      el("button", {
        class: "btn btn--ghost btn--sm",
        type: "button",
        text: "Cancel booking",
        onclick: (event) => beginCancellation(booking, event.currentTarget),
      }),
    );
  }

  return el(
    "article",
    { class: "ticket-row" },
    el(
      "div",
      { class: "ticket-row__main" },
      el(
        "div",
        { class: "ticket-row__heading" },
        el("h3", {}, titleNode),
        status,
      ),
      el("p", {
        class: "ticket-row__reference",
        text: `Reference ${booking.reference}`,
      }),
      el("div", { class: "ticket-row__details" }, details),
    ),
    el("div", { class: "ticket-row__actions" }, actions),
  );
}

function renderBookings(bookings, events, tickets = []) {
  const eventById = new Map(events.map((event) => [event.id, event]));

  if (bookings.length === 0) {
    mount(
      bookingList,
      el(
        "div",
        { class: "state" },
        el("h3", { text: "No bookings yet" }),
        el("p", {
          text: "Events you book will appear here.",
        }),
        el("a", {
          class: "btn btn--dark",
          href: "/pages/explore.html",
          text: "Explore events",
        }),
      ),
    );

    showMessage("");
    return;
  }

  const rows = bookings.map((booking) => {
    const row = bookingRow(booking, eventById);

    const bookingTickets = tickets.filter(
      (ticket) => ticket.bookingReference === booking.reference,
    );

    if (bookingTickets.length > 0) {
      const ticketItems = bookingTickets.map((ticket) => {
        const item = el(
          "div",
          { class: "ticket-row__qr-item" },
          el("p", {
            text: `Ticket ${ticket.id.slice(0, 8)} — ${ticket.status}`,
          }),
        );

        if (ticket.status === "valid" && ticket.qrToken) {
          const canvas = el("canvas", {
            class: "ticket-row__qr",
            width: "180",
            height: "180",
            "aria-label": "Ticket QR code",
          });

          item.append(canvas);

          window.QRCode.toCanvas(canvas, ticket.qrToken, {
            width: 180,
            margin: 2,
          }).catch(() => {
            item.append(
              el("p", {
                text: "QR code could not be generated. Refresh to try again.",
              }),
            );
          });
        }

        return item;
      });

      const ticketSection = el(
        "div",
        { class: "ticket-row__qr-list" },
        el("h4", { text: "Your issued tickets" }),
        ...ticketItems,
      );

      row.append(ticketSection);
    }

    return row;
  });

  mount(bookingList, rows);

  showMessage(
    `${bookings.length} ${bookings.length === 1 ? "booking" : "bookings"}`,
  );
}

async function loadBookings() {
  bookingList.setAttribute("aria-busy", "true");
  showMessage("Loading your bookings…");

  try {
    const [bookings, events, tickets] = await Promise.all([
      listMyBookings(),
      listEvents(),
      listMyTickets(),
    ]);

    renderBookings(bookings, events, tickets);
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.code === "INVALID_SESSION") {
      showMessage("Sign in as an attendee to view your tickets.", "error");

      mount(
        bookingList,
        el("a", {
          class: "btn btn--dark",
          href: "/pages/login.html",
          text: "Log in",
        }),
      );
    } else {
      showMessage(
        error instanceof ApiError
          ? error.message
          : "Your bookings could not be loaded.",
        "error",
      );

      mount(
        bookingList,
        el("button", {
          class: "btn btn--dark",
          type: "button",
          text: "Try again",
          onclick: loadBookings,
        }),
      );
    }

    return false;
  } finally {
    bookingList.setAttribute("aria-busy", "false");
  }
}

async function beginCancellation(booking, button) {
  if (button) {
    button.disabled = true;
    button.textContent = "Checking refund…";
  }

  showMessage("Checking the refund policy…");

  try {
    const preview = await previewBookingCancellation(booking.reference);

    activeBooking = booking;
    activePreview = preview;

    $("#refund-amount").textContent = formatTotal(preview.refundAmountKobo);

    $("#refund-percent").textContent = `${preview.refundPercent}%`;

    $("#refund-note").textContent =
      preview.status === "pending"
        ? "This booking has not been paid, so no refund will be issued."
        : preview.refundPercent === 0
          ? "This booking is eligible for cancellation, but it is outside the refund window."
          : "The amount shown is calculated from the event refund policy.";

    cancelError.textContent = "";
    dialog.showModal();
  } catch (error) {
    showMessage(
      error instanceof ApiError
        ? error.message
        : "Refund details could not be loaded.",
      "error",
    );
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = "Cancel booking";
    }
  }
}

$("#cancel-dismiss").addEventListener("click", () => {
  dialog.close();
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    dialog.close();
  }
});

dialog.addEventListener("close", () => {
  if (!confirming) {
    activeBooking = undefined;
    activePreview = undefined;
  }
});

confirmButton.addEventListener("click", async () => {
  if (!activeBooking || !activePreview || confirming) return;

  confirming = true;
  confirmButton.disabled = true;
  confirmButton.textContent = "Cancelling…";
  cancelError.textContent = "";

  try {
    const result = await cancelBooking(activeBooking.reference);

    dialog.close();

    const refundAmount =
      result.refundAmountKobo ?? activePreview.refundAmountKobo;

    const resultMessage =
      result.status === "refunded"
        ? `Booking cancelled. Refund recorded: ${formatTotal(
            refundAmount,
          )} (${activePreview.refundPercent}%).`
        : "Pending booking cancelled. No payment refund was due.";

    const refreshed = await loadBookings();

    showMessage(
      refreshed
        ? resultMessage
        : `${resultMessage} The booking list could not be refreshed; retry to verify its status.`,
      "success",
    );

    announce(message.textContent);
  } catch (error) {
    cancelError.textContent =
      error instanceof ApiError
        ? error.message
        : "Cancellation failed. Please try again.";
  } finally {
    confirming = false;
    confirmButton.disabled = false;
    confirmButton.textContent = "Confirm cancellation";

    activeBooking = undefined;
    activePreview = undefined;
  }
});

async function initialize() {
  try {
    const user = await getCurrentUser();

    if (user.role !== "attendee") {
      showMessage("My Tickets is available to attendee accounts.", "error");

      mount(
        bookingList,
        el("a", {
          class: "btn btn--dark",
          href: "/index.html",
          text: "Return home",
        }),
      );

      bookingList.setAttribute("aria-busy", "false");
      return;
    }

    await loadBookings();
  } catch (error) {
    if (error instanceof ApiError && error.code === "INVALID_SESSION") {
      showMessage("Sign in as an attendee to view your tickets.", "error");

      mount(
        bookingList,
        el("a", {
          class: "btn btn--dark",
          href: "/pages/login.html",
          text: "Log in",
        }),
      );

      bookingList.setAttribute("aria-busy", "false");
      return;
    }

    showMessage(
      error instanceof ApiError
        ? error.message
        : "Your account could not be verified.",
      "error",
    );

    mount(
      bookingList,
      el("button", {
        class: "btn btn--dark",
        type: "button",
        text: "Try again",
        onclick: initialize,
      }),
    );

    bookingList.setAttribute("aria-busy", "false");
  }
}

initialize();
