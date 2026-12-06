// Shared header and footer, injected into every page so navigation lives in one place.
import { el, $ } from '../lib/dom.js';

const NAV = [
  { href: '/index.html', label: 'Home', id: 'home' },
  { href: '/pages/explore.html', label: 'Explore', id: 'explore' },
  { href: '/index.html#organizers', label: 'For organizers', id: 'organizers' },
];

const ticketIcon = () => {
  const wrap = document.createElement('span');
  wrap.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 1 0-6V6H3z"/><path d="M14 6v12" stroke-dasharray="2 3"/></svg>';
  return wrap.firstChild;
};

function buildHeader(active) {
  const links = NAV.map((item) =>
    el('a', {
      class: 'site-nav__link',
      href: item.href,
      'aria-current': item.id === active ? 'page' : false,
      text: item.label,
    }),
  );

  const nav = el(
    'nav',
    { class: 'site-nav', id: 'site-nav', 'aria-label': 'Main' },
    el('div', { class: 'site-nav__links' }, links),
    el(
      'div',
      { class: 'site-nav__actions' },
      el('a', { class: 'btn btn--ghost btn--sm', href: '/pages/login.html', text: 'Log in' }),
      el('a', { class: 'btn btn--dark btn--sm', href: '/pages/register.html', text: 'Sign up' }),
    ),
  );

  const toggle = el(
    'button',
    { class: 'nav-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'site-nav' },
    el('span', { class: 'visually-hidden', text: 'Menu' }),
  );
  toggle.insertAdjacentHTML(
    'beforeend',
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  );

  const mobile = window.matchMedia('(max-width: 860px)');
  const sync = () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    nav.hidden = mobile.matches && !open;
  };
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
    sync();
  });
  nav.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobile.matches) {
      toggle.setAttribute('aria-expanded', 'false');
      sync();
      toggle.focus();
    }
  });
  mobile.addEventListener('change', sync);
  sync();

  return el(
    'header',
    { class: 'site-header' },
    el(
      'div',
      { class: 'container site-header__inner' },
      el('a', { class: 'brand', href: '/index.html', 'aria-label': 'Gatherly home' }, el('span', { class: 'brand__mark' }, ticketIcon()), 'Gatherly'),
      toggle,
      nav,
    ),
  );
}

function footerColumn(title, items) {
  return el(
    'div',
    {},
    el('h2', { text: title }),
    el('ul', {}, items.map(([label, href]) => el('li', {}, el('a', { href, text: label })))),
  );
}

function buildFooter() {
  return el(
    'footer',
    { class: 'site-footer' },
    el(
      'div',
      { class: 'container' },
      el(
        'div',
        { class: 'site-footer__grid' },
        el(
          'div',
          {},
          el('a', { class: 'brand', href: '/index.html' }, el('span', { class: 'brand__mark' }, ticketIcon()), 'Gatherly'),
          el('p', { class: 'site-footer__tagline', text: 'Organizers publish events. Attendees buy tickets. Staff check people in.' }),
        ),
        footerColumn('Discover', [
          ['Explore events', '/pages/explore.html'],
          ['Music', '/pages/explore.html?category=Music'],
          ['Tech', '/pages/explore.html?category=Tech'],
          ['Online events', '/pages/explore.html?mode=online'],
        ]),
        footerColumn('Organizers', [
          ['Start organizing', '/pages/register.html?role=organizer'],
          ['How it works', '/index.html#organizers'],
        ]),
        footerColumn('Account', [
          ['Log in', '/pages/login.html'],
          ['Sign up', '/pages/register.html'],
        ]),
      ),
      el('p', { class: 'site-footer__legal', text: 'Capstone project. Sample data only: no real events, payments or tickets.' }),
    ),
  );
}

/** Call once per page: `initLayout('explore')` marks that nav item as current. */
export function initLayout(active) {
  const skip = el('a', { class: 'skip-link', href: '#main', text: 'Skip to main content' });
  const live = el('div', { id: 'live-region', class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  document.body.prepend(skip, buildHeader(active));
  document.body.append(buildFooter(), live);
  if (!$('#main')) console.warn('Page is missing <main id="main">');
}
