// Event card, skeletons and the loading / empty / error states shared by listing pages.
import { el } from '../lib/dom.js';
import { formatDayShort, formatTime } from '../lib/dates.js';
import { formatPrice } from '../lib/format.js';
import { availability, cheapestAvailableTier, seatsLeft } from '../lib/booking.js';

export const eventUrl = (id) => `/pages/event.html?id=${encodeURIComponent(id)}`;

export function eventCard(event) {
  const status = availability(event);
  const start = new Date(event.startsAt);
  const cheapest = cheapestAvailableTier(event);

  const badges = el(
    'div',
    { class: 'event-card__badges' },
    el('span', { class: 'badge', text: event.category }),
    event.mode === 'online' ? el('span', { class: 'badge badge--accent', text: 'Online' }) : null,
    status === 'sold-out' ? el('span', { class: 'badge badge--danger', text: 'Sold out' }) : null,
  );

  const stock =
    status === 'low'
      ? el('span', { class: 'event-card__stock event-card__stock--low', text: `Only ${seatsLeft(event)} left` })
      : null;

  return el(
    'article',
    { class: 'event-card' },
    el(
      'div',
      { class: 'event-card__media' },
      el('img', { src: `/assets/img/events/${event.image}`, alt: '', loading: 'lazy', width: '1200', height: '750' }),
      badges,
    ),
    el(
      'div',
      { class: 'event-card__body' },
      el('p', { class: 'event-card__date', text: `${formatDayShort(start)} · ${formatTime(start)}` }),
      el('h3', { class: 'event-card__title' }, el('a', { href: eventUrl(event.id), text: event.title })),
      el('p', { class: 'event-card__meta', text: event.mode === 'online' ? 'Online event' : `${event.venue}, ${event.city}` }),
      el(
        'div',
        { class: 'event-card__footer' },
        el('span', {
          class: 'event-card__price',
          text: cheapest ? (cheapest.priceKobo === 0 ? 'Free' : `From ${formatPrice(cheapest.priceKobo)}`) : 'Sold out',
        }),
        stock,
      ),
    ),
  );
}

export function skeletonGrid(count = 6) {
  return el(
    'div',
    { class: 'event-grid', 'aria-hidden': 'true' },
    Array.from({ length: count }, () => el('div', { class: 'skeleton skeleton--card' })),
  );
}

export function emptyState({ title, message, action }) {
  return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: message }), action ?? null);
}

export function errorState({ title = 'Something went wrong', message, onRetry }) {
  return el(
    'div',
    { class: 'state state--error', role: 'alert' },
    el('h3', { text: title }),
    el('p', { text: message }),
    onRetry ? el('button', { class: 'btn btn--dark', type: 'button', text: 'Try again', onclick: onRetry }) : null,
  );
}
