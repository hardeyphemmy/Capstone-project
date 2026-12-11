import { initLayout } from '../components/layout.js';
import { eventCard, skeletonGrid, emptyState, errorState } from '../components/event-card.js';
import { listEvents, listCategories } from '../api.js';
import { DATE_PRESETS, parseDateInput } from '../lib/dates.js';
import { filterEvents, criteriaFromParams, criteriaToParams, countActiveFilters, DEFAULT_CRITERIA } from '../lib/filters.js';
import { sortEvents, SORT_OPTIONS } from '../lib/sort.js';
import { citiesFrom } from '../lib/cities.js';
import { pluralize } from '../lib/format.js';
import { el, $, $$, mount, debounce, announce } from '../lib/dom.js';

initLayout('explore');

const form = $('#filters-form');
const resultsTarget = $('#results');
const sortSelect = $('#f-sort');

let events = [];
let criteria = criteriaFromParams(new URLSearchParams(location.search));
let sortKey = SORT_OPTIONS.includes(new URLSearchParams(location.search).get('sort'))
  ? new URLSearchParams(location.search).get('sort')
  : 'date';

// ---------- Form <-> state ----------
function fillSelect(select, options, selected) {
  mount(select, options.map(({ value, label }) => el('option', { value, text: label })));
  select.value = options.some((o) => o.value === selected) ? selected : options[0].value;
}

function writeFormFromCriteria() {
  form.elements.q.value = criteria.q;
  form.elements.category.value = criteria.category;
  form.elements.city.value = criteria.city;
  form.elements.date.value = criteria.date;
  form.elements.from.value = criteria.from;
  form.elements.to.value = criteria.to;
  form.elements.minPrice.value = criteria.minPrice;
  form.elements.maxPrice.value = criteria.maxPrice;
  for (const radio of $$('input[name="mode"]', form)) radio.checked = radio.value === criteria.mode;
  sortSelect.value = sortKey;
}

function readCriteriaFromForm() {
  const data = new FormData(form);
  return {
    q: String(data.get('q') ?? '').trim(),
    category: data.get('category'),
    city: data.get('city'),
    mode: data.get('mode'),
    date: data.get('date'),
    from: data.get('from') ?? '',
    to: data.get('to') ?? '',
    minPrice: data.get('minPrice') ?? '',
    maxPrice: data.get('maxPrice') ?? '',
  };
}

function syncUrl() {
  const params = criteriaToParams(criteria);
  if (sortKey !== 'date') params.set('sort', sortKey);
  const query = params.toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

// ---------- Validation of the custom date range ----------
function validateDates() {
  const error = $('#date-error');
  const fromInput = form.elements.from;
  const toInput = form.elements.to;
  let message = '';
  if (criteria.date === 'custom') {
    const from = criteria.from && parseDateInput(criteria.from);
    const to = criteria.to && parseDateInput(criteria.to);
    if ((criteria.from && !from) || (criteria.to && !to)) message = 'Enter valid dates.';
    else if (from && to && to < from) message = 'The end date must be on or after the start date.';
  }
  error.textContent = message;
  fromInput.setAttribute('aria-invalid', String(Boolean(message)));
  toInput.setAttribute('aria-invalid', String(Boolean(message)));
  if (message) {
    fromInput.setAttribute('aria-describedby', 'date-error');
    toInput.setAttribute('aria-describedby', 'date-error');
  } else {
    fromInput.removeAttribute('aria-describedby');
    toInput.removeAttribute('aria-describedby');
  }
  return !message;
}

function validatePrices() {
  const error = $('#price-error');
  const minimum = criteria.minPrice === '' ? null : Number(criteria.minPrice);
  const maximum = criteria.maxPrice === '' ? null : Number(criteria.maxPrice);
  const invalid = (minimum !== null && (!Number.isFinite(minimum) || minimum < 0))
    || (maximum !== null && (!Number.isFinite(maximum) || maximum < 0))
    || (minimum !== null && maximum !== null && minimum > maximum);
  error.textContent = invalid ? 'Enter valid amounts, with the maximum at or above the minimum.' : '';
  for (const input of [form.elements.minPrice, form.elements.maxPrice]) {
    input.setAttribute('aria-invalid', String(invalid));
    if (invalid) input.setAttribute('aria-describedby', 'price-error');
    else input.removeAttribute('aria-describedby');
  }
  return !invalid;
}

// ---------- Rendering ----------
function activeChipList() {
  const labelFor = (key) => {
    switch (key) {
      case 'q': return `“${criteria.q}”`;
      case 'category': return criteria.category;
      case 'city': return criteria.city;
      case 'mode': return criteria.mode === 'online' ? 'Online' : 'In person';
      case 'date': {
        const preset = DATE_PRESETS.find((p) => p.value === criteria.date)?.label ?? criteria.date;
        return criteria.date === 'custom' ? `${criteria.from || '…'} to ${criteria.to || '…'}` : preset;
      }
      case 'minPrice': return `From ₦${Number(criteria.minPrice).toLocaleString('en-NG')}`;
      case 'maxPrice': return `Up to ₦${Number(criteria.maxPrice).toLocaleString('en-NG')}`;
      default: return '';
    }
  };
  return ['q', 'category', 'city', 'mode', 'date', 'minPrice', 'maxPrice']
    .filter((key) => criteria[key] !== DEFAULT_CRITERIA[key])
    .map((key) =>
      el(
        'li',
        {},
        el(
          'button',
          {
            class: 'chip',
            type: 'button',
            'aria-label': `Remove filter: ${labelFor(key)}`,
            onclick: () => {
              criteria = { ...criteria, [key]: DEFAULT_CRITERIA[key] };
              if (key === 'date') criteria = { ...criteria, from: '', to: '' };
              writeFormFromCriteria();
              update();
            },
          },
          labelFor(key),
          el('span', { class: 'chip__x', 'aria-hidden': 'true', text: '×' }),
        ),
      ),
    );
}

function renderResults() {
  const valid = validateDates() && validatePrices();
  const matches = valid ? sortEvents(filterEvents(events, criteria), sortKey) : [];
  const title = $('#results-title');

  if (!valid) {
    title.textContent = 'Check your filters';
    mount(resultsTarget, emptyState({ title: 'Fix the filter values', message: 'Check the date range and ticket price amounts.' }));
    return;
  }

  title.textContent = pluralize(matches.length, 'event') + ' found';
  announce(title.textContent);

  if (matches.length === 0) {
    const filtered = countActiveFilters(criteria) > 0;
    mount(
      resultsTarget,
      emptyState({
        title: filtered ? 'No events match your filters' : 'No events yet',
        message: filtered
          ? 'Try a different search, widen the dates, or clear a filter.'
          : 'New events are added regularly. Check back soon.',
        action: filtered ? el('button', { class: 'btn btn--dark', type: 'button', text: 'Clear all filters', onclick: resetAll }) : null,
      }),
    );
    return;
  }
  mount(resultsTarget, el('div', { class: 'event-grid' }, matches.map(eventCard)));
}

function renderChrome() {
  mount($('#active-chips'), activeChipList());
  const count = countActiveFilters(criteria);
  const badge = $('#filters-count');
  badge.hidden = count === 0;
  badge.textContent = String(count);
  $('#date-range').hidden = criteria.date !== 'custom';
  $('#city-hint').hidden = criteria.city === 'all';
}

function update() {
  syncUrl();
  renderChrome();
  renderResults();
}

function resetAll() {
  criteria = { ...DEFAULT_CRITERIA };
  sortKey = 'date';
  writeFormFromCriteria();
  update();
}

// ---------- Events ----------
const onFormChange = () => {
  const next = readCriteriaFromForm();
  // Ignore no-op events. Re-rendering would replace the clicked button between
  // mousedown (which blurs the search box and fires "change") and mouseup,
  // and the click would be lost.
  if (criteriaToParams(next).toString() === criteriaToParams(criteria).toString()) return;
  criteria = next;
  update();
};
form.addEventListener('change', onFormChange);
form.addEventListener('input', debounce((event) => {
  if (event.target.name === 'q') onFormChange();
}, 200));
form.addEventListener('submit', (event) => event.preventDefault());
$('#reset-filters').addEventListener('click', resetAll);
sortSelect.addEventListener('change', () => {
  sortKey = sortSelect.value;
  update();
});

// Collapsible filters on small screens.
const toggle = $('#filters-toggle');
const mobile = window.matchMedia('(max-width: 900px)');
const syncFilterPanel = () => {
  form.hidden = mobile.matches && toggle.getAttribute('aria-expanded') !== 'true';
};
toggle.addEventListener('click', () => {
  toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  syncFilterPanel();
});
mobile.addEventListener('change', syncFilterPanel);

// ---------- Load ----------
async function load() {
  mount(resultsTarget, skeletonGrid(6));
  $('#results-title').textContent = 'Loading events…';
  try {
    const [loaded, categories] = await Promise.all([listEvents(), listCategories()]);
    events = loaded;
    fillSelect(form.elements.category, [{ value: 'all', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: c.label }))], criteria.category);
    fillSelect(form.elements.city, [{ value: 'all', label: 'All cities' }, ...citiesFrom(events).map((c) => ({ value: c, label: c }))], criteria.city);
    fillSelect(form.elements.date, DATE_PRESETS, criteria.date);
    // Drop values the data does not know about (for example a stale shared link).
    criteria = { ...criteria, category: form.elements.category.value, city: form.elements.city.value, date: form.elements.date.value };
    writeFormFromCriteria();
    update();
  } catch {
    $('#results-title').textContent = 'Events unavailable';
    mount(resultsTarget, errorState({ title: 'We could not load events', message: 'Check your connection and try again.', onRetry: load }));
  }
}

syncFilterPanel();
load();
