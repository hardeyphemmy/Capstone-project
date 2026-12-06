import { initLayout } from '../components/layout.js';
import { emptyState, errorState } from '../components/event-card.js';
import { getEvent, createBooking, ApiError } from '../api.js';
import { formatDayLong, formatTimeRange } from '../lib/dates.js';
import { formatPrice, formatTotal, initials, pluralize } from '../lib/format.js';
import { isTierSoldOut, isEventSoldOut, remaining, maxSelectable, setQuantity, summarize, MAX_TICKETS_PER_BOOKING } from '../lib/booking.js';
import { el, $, mount, announce } from '../lib/dom.js';

initLayout('explore');

const root = $('#event-root');
const eventId = new URLSearchParams(location.search).get('id');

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
            ? null
            : el(
                'div',
                { class: 'stepper', role: 'group', 'aria-labelledby': nameId },
                el('button', { type: 'button', 'aria-label': `Remove one ${tier.name} ticket`, dataset: { tier: tier.id, action: 'dec' }, disabled: qty === 0, onclick: () => change(qty - 1), text: '−' }),
                el('output', { 'aria-live': 'off', text: String(qty) }),
                el('button', { type: 'button', 'aria-label': `Add one ${tier.name} ticket`, dataset: { tier: tier.id, action: 'inc' }, disabled: qty >= max, onclick: () => change(qty + 1), text: '+' }),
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
        await createBooking({ eventId: event.id, selection });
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
      el('p', { class: 'booking__fineprint', text: 'No payment is taken. Checkout is added in a later build.' }),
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
