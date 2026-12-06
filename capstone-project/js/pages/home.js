import { initLayout } from '../components/layout.js';
import { eventCard, skeletonGrid, emptyState, errorState } from '../components/event-card.js';
import { listEvents, listCategories } from '../api.js';
import { citiesFrom } from '../lib/cities.js';
import { el, $, mount } from '../lib/dom.js';

initLayout('home');

const FEATURED_COUNT = 3;
const UPCOMING_COUNT = 6;

function renderGrid(target, events, emptyMessage) {
  if (events.length === 0) {
    mount(target, emptyState({ title: 'No events yet', message: emptyMessage }));
    return;
  }
  mount(target, el('div', { class: 'event-grid' }, events.map(eventCard)));
}

function renderCategories(categories) {
  mount(
    $('#category-grid'),
    categories.map((category) =>
      el(
        'li',
        {},
        el(
          'a',
          { class: 'category-card', href: `/pages/explore.html?category=${encodeURIComponent(category.id)}` },
          el('img', { src: `/assets/img/events/${category.image}.svg`, alt: '', width: '64', height: '64', loading: 'lazy' }),
          el('div', {}, el('strong', { text: category.label }), el('span', { text: category.blurb })),
        ),
      ),
    ),
  );
}

function fillCityOptions(cities) {
  const select = $('#hero-city');
  for (const city of cities) select.append(el('option', { value: city, text: city }));
}

async function load() {
  const featuredTarget = $('#featured-events');
  const upcomingTarget = $('#upcoming-events');
  mount(featuredTarget, skeletonGrid(FEATURED_COUNT));
  mount(upcomingTarget, skeletonGrid(UPCOMING_COUNT));

  const [categories, eventsResult] = await Promise.all([
    listCategories(),
    listEvents().then((events) => ({ events }), (error) => ({ error })),
  ]);
  renderCategories(categories);

  if (eventsResult.error) {
    const retry = () => load();
    const failure = (target) =>
      mount(target, errorState({ title: 'We could not load events', message: 'Check your connection and try again.', onRetry: retry }));
    failure(featuredTarget);
    failure(upcomingTarget);
    return;
  }

  const { events } = eventsResult;
  fillCityOptions(citiesFrom(events));
  const featured = events.filter((event) => event.featured).slice(0, FEATURED_COUNT);
  renderGrid(featuredTarget, featured, 'Featured events will appear here soon.');
  // Featured events already have their own section, so don't repeat them here.
  const featuredIds = new Set(featured.map((event) => event.id));
  const upcoming = events.filter((event) => !featuredIds.has(event.id)).slice(0, UPCOMING_COUNT);
  renderGrid(upcomingTarget, upcoming, 'New events are added regularly. Check back soon.');
}

load();
