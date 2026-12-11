import { initLayout } from '../components/layout.js';
import { emptyState, errorState } from '../components/event-card.js';
import { getEvent, createBooking, payBooking, expireBooking, getCurrentUser, listWaitlistOffers, joinWaitlist, acceptWaitlistOffer, ApiError, MOCK_PAYMENT_CARDS } from '../api.js';
import { formatDayLong, formatTimeRange } from '../lib/dates.js';
import { formatPrice, formatTotal, initials, pluralize } from '../lib/format.js';
import { isTierSoldOut, isEventSoldOut, remaining, maxSelectable, setQuantity, summarize, MAX_TICKETS_PER_BOOKING } from '../lib/booking.js';
import { el, $, mount, announce } from '../lib/dom.js';

initLayout('explore');

const root = $('#event-root');
const eventId = new URLSearchParams(location.search).get('id');
let checkoutTimer;
let offerTimer;

function stopCheckoutTimer() {
  if (checkoutTimer) clearInterval(checkoutTimer);
  checkoutTimer = undefined;
}

function stopOfferTimer() {
  if (offerTimer) clearInterval(offerTimer);
  offerTimer = undefined;
}

function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function checkoutLines(booking) {
  return booking.lines.map((line) =>
    el(
      'li',
      {},
      el('span', { text: `${line.quantity} × ${line.name}` }),
      el('span', { text: formatTotal(line.lineKobo) }),
    ),
  );
}

async function returnToEvent() {
  root.setAttribute('aria-busy', 'true');
  try {
    renderEvent(await getEvent(eventId));
  } catch (error) {
    const message = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
    mount(root, errorState({ title: 'We could not reload this event', message, onRetry: returnToEvent }));
    root.setAttribute('aria-busy', 'false');
  }
}

function renderExpiredCheckout(booking) {
  stopCheckoutTimer();
  stopOfferTimer();
  mount(
    root,
    el(
      'section',
      { class: 'checkout-result', 'aria-labelledby': 'checkout-expired-title' },
      el('h1', { id: 'checkout-expired-title', text: 'Checkout expired' }),
      el('p', { role: 'status', 'aria-live': 'polite', text: 'Your ticket hold was released. Choose tickets again to start a new checkout.' }),
      el('p', { class: 'checkout-result__event', text: booking.eventTitle }),
      el('button', { class: 'btn btn--dark', type: 'button', onclick: returnToEvent, text: 'Back to event' }),
    ),
  );
  root.setAttribute('aria-busy', 'false');
  announce('Checkout expired. The ticket hold was released.');
}

function renderPaymentConfirmation(booking) {
  stopCheckoutTimer();
  stopOfferTimer();
  mount(
    root,
    el(
      'section',
      { class: 'checkout-result', 'aria-labelledby': 'payment-success-title' },
      el('h1', { id: 'payment-success-title', text: 'Payment complete' }),
      el('p', { role: 'status', 'aria-live': 'polite', text: 'Mock payment approved. No real payment was taken.' }),
      el('p', { class: 'checkout-result__event', text: booking.eventTitle }),
      el('ul', { class: 'checkout__lines' }, checkoutLines(booking)),
      el('p', { class: 'checkout__total' }, el('span', { text: 'Total' }), el('span', { text: formatTotal(booking.totalPriceKobo) })),
      el('p', { class: 'checkout-result__reference', text: `Mock booking reference: ${booking.reference}` }),
      el('button', { class: 'btn btn--dark', type: 'button', onclick: returnToEvent, text: 'Back to event' }),
    ),
  );
  root.setAttribute('aria-busy', 'false');
  announce('Mock payment approved. No real payment was taken.');
}

async function expireCheckout(booking) {
  stopCheckoutTimer();
  try {
    const expired = await expireBooking(booking.reference);
    if (expired.status === 'paid') renderPaymentConfirmation(expired);
    else renderExpiredCheckout(expired);
  } catch (error) {
    const message = error instanceof ApiError ? error.message : 'We could not complete checkout expiry.';
    mount(root, errorState({ title: 'Checkout could not be completed', message, onRetry: () => expireCheckout(booking) }));
    root.setAttribute('aria-busy', 'false');
  }
}

function renderCheckout(booking) {
  stopCheckoutTimer();
  stopOfferTimer();

  const countdown = el('span', { class: 'checkout__countdown-value' });
  const feedback = el('p', { class: 'checkout__feedback', role: 'alert', 'aria-live': 'assertive' });
  const cardInput = el('input', {
    class: 'input',
    id: 'mock-card-number',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'off',
    maxlength: '23',
    pattern: '[0-9 ]{16,23}',
    required: true,
    'aria-describedby': 'mock-card-help',
  });
  const payButton = el('button', {
    class: 'btn btn--primary btn--lg btn--block',
    type: 'submit',
    text: 'Pay with mock card',
  });
  const form = el(
    'form',
    { class: 'checkout__form' },
    el('div', { class: 'field' }, el('label', { for: 'mock-card-number', text: 'Mock card number' }), cardInput),
    el(
      'p',
      { class: 'hint', id: 'mock-card-help' },
      `Demo only. Success: ${MOCK_PAYMENT_CARDS.success.replace(/(\d{4})(?=\d)/g, '$1 ')}. Decline: ${MOCK_PAYMENT_CARDS.decline.replace(/(\d{4})(?=\d)/g, '$1 ')}.`,
    ),
    feedback,
    payButton,
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    feedback.textContent = '';
    cardInput.disabled = true;
    payButton.disabled = true;
    payButton.textContent = 'Processing mock payment…';
    try {
      const paid = await payBooking(booking.reference, { cardNumber: cardInput.value });
      renderPaymentConfirmation(paid);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CHECKOUT_EXPIRED') {
        if (booking.backend) renderExpiredCheckout(booking);
        else await expireCheckout(booking);
        return;
      }
      feedback.textContent = error instanceof ApiError
        ? error.message
        : 'Something went wrong. Please try again.';
      cardInput.value = '';
      cardInput.disabled = false;
      payButton.disabled = false;
      payButton.textContent = 'Pay with mock card';
      cardInput.focus();
    }
  });

  mount(
    root,
    el(
      'section',
      { class: 'checkout', 'aria-labelledby': 'checkout-title' },
      el('h1', { id: 'checkout-title', text: 'Checkout' }),
      el('p', { class: 'checkout__event', text: booking.eventTitle }),
      el('p', { class: 'checkout__timer', role: 'timer', 'aria-live': 'off', 'aria-label': 'Checkout time remaining' }, 'Time remaining: ', countdown),
      el('h2', { text: 'Your tickets' }),
      el('ul', { class: 'checkout__lines' }, checkoutLines(booking)),
      el('p', { class: 'checkout__total' }, el('span', { text: 'Total' }), el('span', { text: formatTotal(booking.totalPriceKobo) })),
      el('div', { class: 'checkout__payment' }, el('h2', { text: 'Mock card payment' }), el('p', { class: 'checkout__disclaimer', text: 'Demo only. No real payment is processed and card details are not saved.' }), form),
    ),
  );
  root.setAttribute('aria-busy', 'false');
  cardInput.focus();

  let expirationStarted = false;
  const updateCountdown = () => {
    const milliseconds = booking.expiresAt - Date.now();
    countdown.textContent = formatCountdown(milliseconds);
    if (!booking.backend && milliseconds <= 0 && !expirationStarted) {
      expirationStarted = true;
      void expireCheckout(booking);
    }
  };
  updateCountdown();
  if (!expirationStarted) checkoutTimer = setInterval(updateCountdown, 1000);
}

const icon = (path) => {
  const span = document.createElement('span');
  span.className = 'fact__icon';
  span.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  return span;
};
const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
};

function fact(iconPath, label, value, sub) {
  return el('div', { class: 'fact' }, icon(iconPath), el('div', {}, el('dt', { text: label }), el('dd', {}, value, sub ? el('small', { text: sub }) : null)));
}

function waitlistErrorMessage(error) {
  if (!(error instanceof ApiError)) return 'We could not complete that waitlist action. Please try again.';
  if (error.code === 'INVALID_SESSION') return 'Your session has expired. Sign in again to join a waitlist.';
  if (error.code === 'FORBIDDEN') return error.message || 'An attendee account is required for waitlist offers.';
  if (error.code === 'DUPLICATE_WAITLIST_ENTRY') return 'You are already on this ticket tier’s waitlist.';
  if (error.code === 'VALIDATION') return error.message;
  if (error.code === 'INVALID_STATE' && /offer/i.test(error.message)) return 'This offer has expired or is no longer available. The server will process its expiry shortly.';
  return error.message;
}

async function initializeWaitlistOffers(target) {
  try {
    const user = await getCurrentUser();
    if (user.role === 'attendee') await refreshWaitlistOffers(target);
    else mount(target,
      el('h2', { id: 'waitlist-offers-title', text: 'Waitlist offers' }),
      el('p', { class: 'waitlist-offers__empty', text: 'Waitlist offers are available to attendee accounts.' }),
    );
  } catch {
    mount(target,
      el('h2', { id: 'waitlist-offers-title', text: 'Waitlist offers' }),
      el('p', { class: 'waitlist-offers__empty' },
        'Sign in as an attendee to see your active offers. ',
        el('a', { class: 'btn btn--dark btn--sm', href: '/pages/login.html', text: 'Sign in' }),
      ),
    );
  }
}

async function refreshWaitlistOffers(target) {
  stopOfferTimer();
  mount(target,
    el('div', { class: 'waitlist-offers__heading' },
      el('div', {}, el('h2', { id: 'waitlist-offers-title', text: 'Your active waitlist offers' }), el('p', { text: 'Offer deadlines are enforced by the server.' })),
      el('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Refresh', onclick: () => void refreshWaitlistOffers(target) }),
    ),
    el('p', { class: 'waitlist-offers__empty', text: 'Loading offers…', role: 'status' }),
  );
  try {
    const offers = await listWaitlistOffers();
    const heading = () => el('div', { class: 'waitlist-offers__heading' },
      el('div', {}, el('h2', { id: 'waitlist-offers-title', text: 'Your active waitlist offers' }), el('p', { text: 'Offer deadlines are enforced by the server.' })),
      el('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Refresh', onclick: () => void refreshWaitlistOffers(target) }),
    );
    if (!offers.length) {
      mount(target, heading(), el('p', { class: 'waitlist-offers__empty', text: 'You have no active offers right now.', role: 'status' }));
      return;
    }
    const feedback = el('p', { class: 'waitlist-offers__feedback', role: 'status', 'aria-live': 'polite' });
    const cards = offers.map((offer) => {
      const countdown = el('time', { class: 'waitlist-offers__countdown', datetime: offer.expiresAt });
      const update = () => {
        const milliseconds = Date.parse(offer.expiresAt) - Date.now();
        countdown.textContent = milliseconds <= 0 ? 'Deadline passed; waiting for server expiry' : formatCountdown(milliseconds);
      };
      update();
      const card = el('article', { class: 'waitlist-offer' },
        el('div', { class: 'waitlist-offer__body' },
          el('h3', { text: offer.eventTitle }),
          el('p', { text: `${offer.tierName} · ${pluralize(offer.quantity, 'ticket')}` }),
          el('p', {}, 'Status: ', el('strong', { text: 'Active' })),
          el('p', {}, 'Accept by ', countdown),
        ),
        el('button', {
          class: 'btn btn--primary btn--sm', type: 'button', text: 'Accept offer',
          onclick: async (click) => {
            click.currentTarget.disabled = true;
            feedback.textContent = '';
            try {
              const booking = await acceptWaitlistOffer(offer);
              renderCheckout(booking);
            } catch (error) {
              const message = waitlistErrorMessage(error);
              await refreshWaitlistOffers(target);
              target.append(el('p', { class: 'waitlist-offers__feedback', role: 'status', 'aria-live': 'polite', text: message }));
            }
          },
        }),
      );
      return { card, update };
    });
    mount(target, heading(), el('div', { class: 'waitlist-offers__list' }, cards.map(({ card }) => card)), feedback);
    offerTimer = setInterval(() => cards.forEach(({ update }) => update()), 1000);
  } catch (error) {
    mount(target,
      el('div', { class: 'waitlist-offers__heading' },
        el('div', {}, el('h2', { id: 'waitlist-offers-title', text: 'Your active waitlist offers' }), el('p', { text: 'Offer deadlines are enforced by the server.' })),
        el('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Retry', onclick: () => void refreshWaitlistOffers(target) }),
      ),
      el('p', { class: 'waitlist-offers__empty', role: 'status', text: waitlistErrorMessage(error) }),
    );
  }
}

function renderEvent(event) {
  document.title = `${event.title} | Gatherly`;
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const online = event.mode === 'online';
  let selection = {};

  // ----- Booking panel (re-rendered on every change; state lives in `selection`) -----
  const panel = el('aside', { class: 'booking', 'aria-labelledby': 'booking-title' });

  function renderPanel() {
    const summary = summarize(event, selection);
    const soldOut = isEventSoldOut(event);

    const tiers = event.tiers.map((tier) => {
      const qty = selection[tier.id] ?? 0;
      const out = isTierSoldOut(tier);
      const left = remaining(tier);
      const max = maxSelectable(tier, selection);
      const otherTierSelected = event.backend && Object.entries(selection)
        .some(([selectedTierId, selectedQuantity]) => selectedTierId !== tier.id && selectedQuantity > 0);
      const nameId = `tier-${tier.id}-name`;
      const change = (next) => {
        selection = setQuantity(selection, tier, next);
        renderPanel();
        // Keep keyboard focus on the same control after the panel redraws.
        $(`[data-tier="${tier.id}"][data-action="${next > qty ? 'inc' : 'dec'}"]`, panel)?.focus();
        announce(`${tier.name}: ${qty === next ? 'no change' : pluralize(selection[tier.id] ?? 0, 'ticket')}`);
      };

      return el(
        'li',
        { class: `tier${qty ? ' tier--selected' : ''}${out ? ' tier--sold-out' : ''}` },
        el('span', { class: 'tier__name', id: nameId, text: tier.name }),
        el('span', { class: 'tier__price', text: formatPrice(tier.priceKobo) }),
        el('span', { class: 'tier__desc', text: tier.description }),
        el(
          'div',
          { class: 'tier__foot' },
          out
            ? el('span', { class: 'badge badge--danger', text: 'Sold out' })
            : el('span', { class: `tier__stock${left <= 10 ? ' tier__stock--low' : ''}`, text: left <= 10 ? `Only ${left} left` : `${left} available` }),
          out
            ? el(
                'div',
                { class: 'waitlist-join' },
                el('label', { for: `waitlist-quantity-${tier.id}`, text: 'Join waitlist for' }),
                el('div', { class: 'waitlist-join__controls' },
                  el('input', {
                    class: 'input waitlist-join__quantity',
                    id: `waitlist-quantity-${tier.id}`,
                    type: 'number', min: '1', max: String(Math.min(MAX_TICKETS_PER_BOOKING, tier.capacity)), value: '1',
                    'aria-label': `Quantity for ${tier.name} waitlist`,
                  }),
                  el('button', {
                    class: 'btn btn--dark btn--sm', type: 'button', text: 'Join waitlist',
                    onclick: async (click) => {
                      const button = click.currentTarget;
                      const feedback = $(`#waitlist-feedback-${tier.id}`, panel);
                      feedback.textContent = '';
                      button.disabled = true;
                      try {
                        const user = await getCurrentUser();
                        if (user.role !== 'attendee') throw new ApiError('FORBIDDEN', 'An attendee account is required to join a waitlist.');
                        if (!event.backend) throw new ApiError('NOT_FOUND', 'This sample event is not connected to the live waitlist. Choose a published Gatherly event.');
                        const quantity = Number($(`#waitlist-quantity-${tier.id}`, panel).value);
                        const result = await joinWaitlist({ eventId: event.id, tierId: tier.id, quantity });
                        feedback.textContent = result.offer
                          ? 'An offer is ready for you. Review it in your active offers below.'
                          : 'You joined the waitlist. We will show an offer here if tickets become available.';
                        announce('You joined the ticket waitlist.');
                        await refreshWaitlistOffers(offersPanel);
                      } catch (error) {
                        feedback.textContent = waitlistErrorMessage(error);
                      } finally {
                        button.disabled = false;
                      }
                    },
                  }),
                ),
                el('p', { class: 'waitlist-join__feedback', id: `waitlist-feedback-${tier.id}`, role: 'status', 'aria-live': 'polite' }),
              )
            : el(
                'div',
                { class: 'stepper', role: 'group', 'aria-labelledby': nameId },
                el('button', { type: 'button', 'aria-label': `Remove one ${tier.name} ticket`, dataset: { tier: tier.id, action: 'dec' }, disabled: qty === 0, onclick: () => change(qty - 1), text: '−' }),
                el('output', { 'aria-live': 'off', text: String(qty) }),
                el('button', { type: 'button', 'aria-label': `Add one ${tier.name} ticket`, dataset: { tier: tier.id, action: 'inc' }, disabled: qty >= max || otherTierSelected, onclick: () => change(qty + 1), text: '+' }),
              ),
        ),
      );
    });

    const lines = summary.lines.map((line) => el('li', {}, el('span', { text: `${line.quantity} × ${line.name}` }), el('span', { text: formatTotal(line.lineKobo) })));

    const notice = el('div', { class: 'booking__notice', id: 'booking-notice', role: 'status' });
    const book = el('button', {
      class: 'btn btn--primary btn--lg btn--block',
      type: 'button',
      disabled: summary.totalQuantity === 0,
      text: soldOut ? 'Sold out' : summary.totalQuantity ? `Book ${pluralize(summary.totalQuantity, 'ticket')}` : 'Select tickets to book',
    });
    book.addEventListener('click', async () => {
      book.disabled = true;
      book.textContent = 'Checking…';
      try {
        const booking = await createBooking({ eventId: event.id, selection });
        renderCheckout(booking);
      } catch (error) {
        const message = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
        mount(notice, el('div', { class: 'notice', text: message }));
        book.textContent = `Book ${pluralize(summary.totalQuantity, 'ticket')}`;
        book.disabled = false;
      }
    });

    mount(
      panel,
      el('h2', { id: 'booking-title', text: 'Choose tickets' }),
      el('p', { class: 'booking__limit', text: `Up to ${MAX_TICKETS_PER_BOOKING} tickets per booking.` }),
      el('ul', { class: 'tiers' }, tiers),
      el(
        'div',
        { class: 'summary' },
        el('h3', { text: 'Booking summary' }),
        summary.lines.length
          ? [el('ul', { class: 'summary__lines' }, lines), el('p', { class: 'summary__total' }, el('span', { text: 'Total' }), el('span', { text: formatTotal(summary.totalKobo) }))]
          : el('p', { class: 'summary__empty', text: 'No tickets selected yet.' }),
      ),
      book,
      notice,
      el('p', { class: 'booking__fineprint', text: 'Mock checkout only. No real payment is taken.' }),
    );
  }
  renderPanel();

  // ----- Main column -----
  const main = el(
    'div',
    { class: 'event-main' },
    el('h1', { text: event.title }),
    el('p', { class: 'event-main__summary', text: event.summary }),
    el(
      'dl',
      { class: 'facts' },
      fact(ICONS.calendar, 'Date', formatDayLong(start)),
      fact(ICONS.clock, 'Time', formatTimeRange(start, end)),
      online ? fact(ICONS.globe, 'Location', 'Online event', event.address) : fact(ICONS.pin, 'Location', event.venue, `${event.address}, ${event.city}`),
    ),
    el('section', { class: 'prose', 'aria-labelledby': 'about-title' }, el('h2', { id: 'about-title', text: 'About this event' }), event.description.map((p) => el('p', { text: p }))),
    el(
      'section',
      { class: 'organizer', 'aria-labelledby': 'org-title' },
      el('h2', { id: 'org-title', text: 'Organizer' }),
      el(
        'div',
        { class: 'organizer__card' },
        el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(event.organizer.name) }),
        el('div', {}, el('strong', { text: event.organizer.name }), el('span', { text: `${event.organizer.bio} ${pluralize(event.organizer.eventsHosted, 'event')} hosted.` })),
      ),
    ),
  );

  const offersPanel = el('section', { class: 'waitlist-offers', 'aria-labelledby': 'waitlist-offers-title' });
  main.append(offersPanel);
  void initializeWaitlistOffers(offersPanel);

  const banner = el(
    'div',
    { class: 'banner' },
    el('img', { src: `/assets/img/events/${event.image}`, alt: `Illustration for ${event.title}`, width: '1200', height: '750' }),
    el('div', { class: 'banner__badges' }, el('span', { class: 'badge', text: event.category }), online ? el('span', { class: 'badge badge--accent', text: 'Online' }) : null),
  );

  mount(
    root,
    el('nav', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' }, el('a', { href: '/pages/explore.html', text: 'Explore' }), ' / ', event.title),
    banner,
    el('div', { class: 'event-layout' }, main, panel),
  );
  root.setAttribute('aria-busy', 'false');
}

async function load() {
  root.setAttribute('aria-busy', 'true');
  if (!eventId) {
    mount(root, el('div', { class: 'not-found' }, emptyState({ title: 'No event selected', message: 'Pick an event from the list to see its details.', action: el('a', { class: 'btn btn--dark', href: '/pages/explore.html', text: 'Browse events' }) })));
    root.setAttribute('aria-busy', 'false');
    return;
  }
  try {
    renderEvent(await getEvent(eventId));
  } catch (error) {
    const notFound = error instanceof ApiError && error.code === 'NOT_FOUND';
    mount(
      root,
      el('div', { class: 'not-found' }, notFound
        ? emptyState({ title: 'Event not found', message: 'It may have been removed or the link is wrong.', action: el('a', { class: 'btn btn--dark', href: '/pages/explore.html', text: 'Browse events' }) })
        : errorState({ title: 'We could not load this event', message: 'Check your connection and try again.', onRetry: load })),
    );
    root.setAttribute('aria-busy', 'false');
  }
}

load();
