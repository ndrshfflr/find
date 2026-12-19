// App wiring: state, data loading and polling, views, filters and settings.
import {
  fetchLiveRecords, searchRecentRecords, searchSpecies, LIVE_MAX_TAKE, REDLIST, SPECIES_GROUPS, redlistByKey,
} from './arterApi.js';
import * as store from './storage.js';
import * as fmt from './format.js';
import { distanceM, LocationWatcher } from './geo.js';
import {
  SORTS, WINDOWS, RADII, RED_LISTED_KEYS, defaultFilters, applyFilters, sortFinds, isOnlyRedListed, isFiltered,
} from './filters.js';
import { FindMap } from './map.js';
import { Sheet } from './sheet.js';
import { DetailsView, Lightbox, badge } from './details.js';
import { FindList } from './list.js';
import { fetchRoute, modeByKey, MODES, DEFAULT_ORS_URL } from './route.js';
import {
  NewFindAlerts, ALERT_RADII, DEFAULT_ALERT_KM, FAV_ALERT_RADII, DEFAULT_FAV_ALERT_KM,
} from './alerts.js';
import { SavedFinds } from './saved.js';
import { Favourites, speciesKey } from './favourites.js';

const POLL_MS = 2 * 60 * 1000; // arter.dk is polled at most every 2 minutes
const WEEK_REFRESH_MS = 15 * 60 * 1000; // the 7-day search is repeated at most every 15 minutes
const WEEK_DAYS = 7;
const $ = (sel) => document.querySelector(sel);
const { esc } = fmt;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const prefs = {
  view: store.load('view', 'map'),
  sort: store.load('sort', 'redlist'),
  filters: { ...defaultFilters(), ...store.load('filters', {}) },
  layer: store.load('layer', 'osm'),
  mapView: store.load('mapView', null),
  legendOpen: store.load('legendOpen', true),
  mode: store.load('mode', 'foot'),
  source: store.load('source', 'live'), // 'live' (latest ~22 h) or 'week' (last 7 days)
};
if (!SORTS.some((s) => s.key === prefs.sort)) prefs.sort = 'redlist';
if (!['map', 'list', 'saved'].includes(prefs.view)) prefs.view = 'map';
if (!['live', 'week'].includes(prefs.source)) prefs.source = 'live';
if (!MODES.some((m) => m.key === prefs.mode)) prefs.mode = 'foot';

const settings = {
  orsKey: store.load('orsKey', ''),
  orsUrl: store.load('orsUrl', ''),
  orthoKey: store.load('orthoKey', ''),
  alertKm: store.load('alertKm', DEFAULT_ALERT_KM), // null = off
  favAlertKm: store.load('favAlertKm', DEFAULT_FAV_ALERT_KM), // 'all' = all of Denmark, null = off
};

const state = {
  finds: [],
  fetchedAt: null,
  fromCache: false,
  error: null,
  loading: false,
  selected: null,
  route: null,
  // 7-day search: its index lags about a day, so it is combined with the live feed.
  // One search for the red-list categories and one for the favourite species.
  week: {
    finds: [], total: 0, fetchedAt: null, key: '',
    favFinds: [], favTotal: 0, favFetchedAt: null, favKey: '',
    error: null, loading: false,
  },
};

const savePref = (key) => store.save(key, prefs[key]);

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

let toastTimer = null;
function toast(html, ms = 4000) {
  const el = $('#toast');
  el.innerHTML = html;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms + (/<a /.test(html) ? 4000 : 0));
}

// Keep --topbar-h in sync so overlays can sit below the header.
new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty('--topbar-h', `${Math.ceil(entry.target.getBoundingClientRect().height)}px`);
}).observe($('.topbar'));

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

let hadFix = false;
let lastSortPos = null;
const locator = new LocationWatcher((pos, locState) => {
  map.setMyPosition(pos);
  $('#btn-locate').classList.toggle('off', locState === 'denied' || locState === 'unavailable');
  $('#radius-hint').hidden = !!pos;

  const firstFix = pos && !hadFix;
  hadFix = hadFix || !!pos;
  if (firstFix) {
    if (!map.userInteracted && !state.selected) map.centerOn(pos, 11);
    details.refreshPosition();
    update();
    lastSortPos = pos;
    return;
  }
  if (!pos) {
    details.refreshPosition();
    return;
  }
  // Moving: refresh distances; re-sort/re-filter only after ~100 m.
  details.refreshPosition({ panel: false });
  list.updateDistances();
  alerts.render();
  const needsResort = prefs.sort === 'nearest' || prefs.filters.radiusKm != null;
  if (needsResort && (!lastSortPos || distanceM(lastSortPos.lat, lastSortPos.lon, pos.lat, pos.lon) > 100)) {
    lastSortPos = pos;
    update();
  }
});

const dist = (f) => {
  const p = locator.position;
  return p ? distanceM(p.lat, p.lon, f.lat, f.lon) : null;
};

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

const map = new FindMap($('#map'), {
  view: prefs.mapView,
  layer: prefs.layer,
  orthoKey: settings.orthoKey,
  onSelect: (f) => selectFind(f),
  isNew: (id) => alerts.isNew(id),
  isFav: (f) => favourites.matches(f),
  onViewChange: (v) => { prefs.mapView = v; savePref('mapView'); },
  onLayerChange: (key) => { prefs.layer = key; savePref('layer'); },
});

const sheet = new Sheet($('#sheet'), {
  onStateChange: (s) => {
    if (s === 'closed') {
      details.clear();
      if (!state.route) map.select(null);
      state.selected = null;
    }
  },
});

const lightbox = new Lightbox($('#lightbox'));

const saved = new SavedFinds((ok) => {
  if (!ok) toast('Kunne ikke gemme på telefonen. Er lageret fuldt?');
  update();
});

const favourites = new Favourites((ok) => {
  if (!ok) toast('Kunne ikke gemme på telefonen. Er lageret fuldt?');
  details.refreshFavourite();
  if ($('#favourites').open) renderFavourites();
  update();
  if (prefs.source === 'week') scheduleWeekSearch();
});
const isFav = (f) => favourites.matches(f);

const details = new DetailsView({
  body: $('#sheet-body'),
  lightbox,
  toast,
  getPosition: () => locator.position,
  getLocationState: () => locator.state,
  getOrsKey: () => settings.orsKey,
  getMode: () => prefs.mode,
  setMode: (m) => { prefs.mode = m; savePref('mode'); },
  onDetails: (find, d) => {
    if (state.selected?.id === find.id) map.drawUncertainty(find, d);
    saved.updateDetails(find.id, d);
  },
  isSaved: (id) => saved.has(id),
  toggleSaved: (f, d) => saved.toggle(f, d),
  getStoredDetails: (id) => saved.details(id),
  isFavourite: isFav,
  toggleFavourite: (f, d) => favourites.toggle({ ...f, taxonId: d?.taxonId }),
  onInAppRoute: (find, mode) => showInAppRoute(find, mode),
  openSettings: () => openSettings(),
});

const list = new FindList({
  el: $('#list'),
  items: $('#list-items'),
  empty: $('#list-empty'),
  onSelect: (f) => selectFind(f, { fromList: true }),
  onRefresh: () => refresh({ manual: true }),
  dist,
  isNew: (id) => alerts.isNew(id),
  isFav,
});

const alerts = new NewFindAlerts({
  el: $('#alert'),
  dist,
  getPosition: () => locator.position,
  isFav,
  onOpen: (f) => selectFind(f, { fromList: true }),
  onChange: () => update(),
});

// ---------------------------------------------------------------------------
// Selection and routes
// ---------------------------------------------------------------------------

function selectFind(find, { fromList = false } = {}) {
  if (!find) return;
  state.selected = find;
  alerts.seenFind(find.id);
  sheet.open('peek');
  details.show(find);
  map.select(find, {
    bottomInset: prefs.view === 'map' ? sheet.visibleHeight('peek') : 0,
    zoomTo: fromList && prefs.view === 'map',
  });
}

let routeAbort = null;
async function showInAppRoute(find, mode) {
  const pos = locator.position;
  if (!pos) {
    toast('Rute på kortet kræver adgang til din placering.');
    return;
  }
  routeAbort?.abort();
  routeAbort = new AbortController();
  toast('Beregner rute…', 10000);
  try {
    const r = await fetchRoute({
      baseUrl: settings.orsUrl, key: settings.orsKey, mode, from: pos, to: find, signal: routeAbort.signal,
    });
    $('#toast').hidden = true;
    state.route = { find, mode, ...r };
    setView('map');
    sheet.close();
    map.select(find);
    map.showRoute(r.geojson, pos, find, 0);
    $('#route-card-title').textContent = find.displayName;
    $('#route-card-summary').textContent = `${modeByKey(mode).label} · ${fmt.distance(r.distance)} · ca. ${fmt.duration(r.duration)}`;
    $('#route-card').hidden = false;
    document.body.classList.add('has-route');
  } catch (err) {
    if (err.name === 'AbortError') return;
    toast(esc(err.message || 'Kunne ikke beregne en rute.'), 6000);
  }
}

function clearRoute() {
  routeAbort?.abort();
  state.route = null;
  map.clearRoute();
  $('#route-card').hidden = true;
  document.body.classList.remove('has-route');
  if (!state.selected) map.select(null);
}

$('#route-card-close').addEventListener('click', clearRoute);
$('#route-card-details').addEventListener('click', () => { if (state.route) selectFind(state.route.find); });

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function saveCache() {
  store.save('cache', { fetchedAt: state.fetchedAt.toISOString(), finds: state.finds.map((f) => ({ ...f, redlist: f.redlist.key })) });
}

function restoreCache() {
  const c = store.load('cache', null);
  if (!c?.finds?.length) return false;
  const date = (s) => (s ? new Date(s) : null);
  state.finds = c.finds.map((f) => ({ ...f, redlist: redlistByKey(f.redlist), observedAt: date(f.observedAt), recordedAt: date(f.recordedAt) }));
  state.fetchedAt = date(c.fetchedAt);
  state.fromCache = true;
  return true;
}

async function refresh({ manual = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  $('#btn-refresh').classList.add('spinning');
  $('#btn-refresh').setAttribute('aria-busy', 'true');
  renderBanner();
  try {
    state.finds = await fetchLiveRecords(LIVE_MAX_TAKE);
    state.fetchedAt = new Date();
    state.fromCache = false;
    state.error = null;
    saveCache();
    alerts.check(state.finds, { redlistKm: settings.alertKm, favKm: settings.favAlertKm });
  } catch (err) {
    state.error = err;
    if (!state.finds.length) restoreCache();
  } finally {
    state.loading = false;
    $('#btn-refresh').classList.remove('spinning');
    $('#btn-refresh').removeAttribute('aria-busy');
    update();
  }
  if (prefs.source === 'week') refreshWeek({ force: manual });
}

/** Red-list values searched in 7-day mode: the selected categories, or RE–NT. */
function weekRedlistKeys() {
  const keys = prefs.filters.redlist.length ? prefs.filters.redlist : RED_LISTED_KEYS;
  return keys.filter((k) => k !== 'unknown');
}

/**
 * arter.dk taxon ids of the favourite species. Species marked from a find
 * before its details loaded have none yet: look those up by name once.
 */
async function favouriteTaxonIds(signal) {
  for (const s of favourites.list().filter((x) => x.taxonId == null)) {
    try {
      const hit = (await searchSpecies(s.scientificName, { signal }))
        .find((t) => speciesKey(t.scientificName) === speciesKey(s.scientificName));
      if (hit) favourites.setTaxonId(s.scientificName, hit.taxonId);
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      // left without an id: tried again on the next search
    }
  }
  return favourites.list().map((s) => s.taxonId).filter((id) => id != null);
}

let weekAbort = null;
async function refreshWeek({ force = false } = {}) {
  const w = state.week;
  weekAbort?.abort();
  const abort = new AbortController();
  weekAbort = abort;
  const isFresh = (at, key, oldKey) => !force && at && Date.now() - at.getTime() < WEEK_REFRESH_MS && key === oldKey;
  try {
    const keys = weekRedlistKeys();
    const key = keys.slice().sort().join(',');
    const ids = await favouriteTaxonIds(abort.signal);
    const favKey = ids.slice().sort((a, b) => a - b).join(',');
    const needRed = keys.length > 0 && !isFresh(w.fetchedAt, key, w.key);
    const needFav = ids.length > 0 && !isFresh(w.favFetchedAt, favKey, w.favKey);
    if (!keys.length) Object.assign(w, { finds: [], total: 0, key });
    if (!ids.length) Object.assign(w, { favFinds: [], favTotal: 0, favKey });
    if (!needRed && !needFav) {
      update();
      return;
    }
    w.loading = true;
    update();
    const [red, fav] = await Promise.all([
      needRed && searchRecentRecords(
        { days: WEEK_DAYS, redlistValues: keys.map((k) => redlistByKey(k).value) },
        { signal: abort.signal },
      ),
      needFav && searchRecentRecords({ days: WEEK_DAYS, taxonIds: ids }, { signal: abort.signal }),
    ]);
    const now = new Date();
    if (red) Object.assign(w, { finds: red.finds, total: red.total, fetchedAt: now, key });
    if (fav) Object.assign(w, { favFinds: fav.finds, favTotal: fav.total, favFetchedAt: now, favKey });
    w.error = null;
  } catch (err) {
    if (err.name === 'AbortError') return;
    w.error = err;
  } finally {
    if (weekAbort === abort) w.loading = false;
  }
  update();
}

/** The finds currently in play: the live feed, or live + the 7-day searches
 * (the searched red-list categories, plus every find of a favourite species). */
function dataset() {
  if (prefs.source !== 'week') return state.finds;
  const keys = new Set(weekRedlistKeys());
  const byId = new Map([...state.week.finds, ...state.week.favFinds].map((f) => [f.id, f]));
  // Add the last day from the live feed (the search lags); the live copy wins.
  state.finds.filter((f) => keys.has(f.redlist.key) || isFav(f)).forEach((f) => byId.set(f.id, f));
  return [...byId.values()];
}

function renderBanner() {
  const el = $('#banner');
  const err = $('#map-error');
  const at = state.fetchedAt ? `kl. ${fmt.clock(state.fetchedAt)}` : '';
  let msg = '';
  let warn = false;
  if (state.error && state.finds.length) {
    warn = true;
    msg = !navigator.onLine || state.error.kind === 'network'
      ? `Offline – data fra ${at}`
      : `${state.error.message} Viser data fra ${at}.`;
  } else if (!navigator.onLine && state.finds.length) {
    warn = true;
    msg = `Offline – data fra ${at}`;
  } else if (state.fromCache && state.loading) {
    msg = `Viser data fra ${at} – henter nye fund…`;
  }
  if (!msg && prefs.source === 'week') {
    const w = state.week;
    if (w.error) {
      warn = true;
      msg = `Kunne ikke søge i de sidste ${WEEK_DAYS} dage: ${w.error.message} Viser kun det seneste døgn.`;
    } else if (w.loading) {
      msg = `Søger i de sidste ${WEEK_DAYS} dage…`;
    } else if (w.total > w.finds.length) {
      msg = `Søgningen viser de ${w.finds.length} nyeste af ${w.total} fund. Vælg færre rødlistekategorier for at se dem alle.`;
    } else if (w.favTotal > w.favFinds.length) {
      msg = `Søgningen viser de ${w.favFinds.length} nyeste af ${w.favTotal} fund af dine favoritarter.`;
    }
  }
  el.textContent = msg;
  el.classList.toggle('warn', warn);
  el.hidden = !msg;

  const fatal = state.error && !state.finds.length;
  err.hidden = !fatal;
  if (fatal) {
    $('#map-error-text').textContent = !navigator.onLine
      ? 'Du er offline, og der er ingen gemte fund endnu.'
      : `Kunne ikke hente fund fra arter.dk. ${state.error.message}`;
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function effectiveFilters() {
  const f = { ...prefs.filters };
  // The radius filter needs my position; without it, it is ignored.
  if (!locator.position) f.radiusKm = null;
  // In 7-day mode the red-list choice decides what is searched for, and
  // dataset() holds just those categories plus the favourite species.
  if (prefs.source === 'week') f.redlist = [];
  return f;
}

function update() {
  const all = dataset();
  const visible = applyFilters(all, effectiveFilters(), dist, isFav);
  const sorted = sortFinds(visible, prefs.sort === 'nearest' && !locator.position ? 'newest' : prefs.sort, dist);
  map.setFinds(sorted);
  if (state.selected) map.select(state.selected);

  const total = all.length;
  if (prefs.view === 'saved') {
    list.render(saved.finds());
    $('#list-empty').textContent = 'Ingen gemte fund endnu. Tryk på Gem i et fund for at gemme det her på telefonen.';
    $('#counter').textContent = saved.count === 1 ? '1 gemt fund' : `${saved.count} gemte fund`;
  } else {
    list.render(sorted);
    $('#list-empty').textContent = 'Ingen fund passer til filtrene.';
    const span = prefs.source === 'week' ? ` · ${WEEK_DAYS} dage` : '';
    $('#counter').textContent = total || !state.loading ? `${visible.length} af ${total} fund${span}` : 'Henter fund…';
  }
  $('#quick-redlisted').setAttribute('aria-pressed', String(isOnlyRedListed(prefs.filters)));
  $('#quick-week').setAttribute('aria-pressed', String(prefs.source === 'week'));
  $('.dot-badge').hidden = !isFiltered(prefs.filters);
  $('#list-sort-select').value = prefs.sort;
  renderBanner();
  if ($('#filters').open) renderFilterPanel();
}

function setView(view) {
  prefs.view = view;
  savePref('view');
  document.body.dataset.view = view;
  $('#list').hidden = view === 'map';
  $('#list').setAttribute('aria-label', view === 'saved' ? 'Gemte fund' : 'Liste over fund');
  $('#tab-map').setAttribute('aria-selected', String(view === 'map'));
  $('#tab-list').setAttribute('aria-selected', String(view === 'list'));
  $('#tab-saved').setAttribute('aria-selected', String(view === 'saved'));
  if (view === 'map') map.invalidate();
  update();
  $('#list').scrollTop = 0;
}

$('#tab-map').addEventListener('click', () => setView('map'));
$('#tab-list').addEventListener('click', () => setView('list'));
$('#tab-saved').addEventListener('click', () => setView('saved'));
$('#btn-refresh').addEventListener('click', () => refresh({ manual: true }));
$('#map-error-retry').addEventListener('click', () => refresh());
$('#list-sort-select').addEventListener('change', (e) => {
  prefs.sort = e.target.value;
  savePref('sort');
  update();
  $('#list').scrollTop = 0;
});

$('#btn-locate').addEventListener('click', () => {
  if (locator.position) {
    map.centerOn(locator.position, Math.max(map.map.getZoom(), 14));
  } else if (locator.state === 'denied') {
    toast('Appen har ikke adgang til din placering. Tillad det i iOS: Indstillinger › Anonymitet & sikkerhed › Lokalitetstjenester › Safari-websteder (eller appen), og prøv igen.', 7000);
    locator.retry();
  } else if (locator.state === 'unavailable') {
    toast('Din placering kan ikke findes lige nu.');
    locator.retry();
  } else {
    toast('Finder din placering…');
    locator.start();
  }
});

// Legend
function renderLegend() {
  const items = REDLIST.filter((r) => r.redListed || ['DD', 'LC'].includes(r.key))
    .map((r) => `<li><span class="swatch${r.redListed ? ' big' : ''}" style="background:${r.color}"></span>${esc(r.code)} ${esc(r.da)}</li>`);
  items.push(`<li><span class="swatch" style="background:${REDLIST.at(-1).color}"></span>NA, NE, ukendt</li>`);
  $('#legend-body').innerHTML = items.join('');
  $('#legend-body').hidden = !prefs.legendOpen;
  $('#legend-toggle').setAttribute('aria-expanded', String(prefs.legendOpen));
}
$('#legend-toggle').addEventListener('click', () => {
  prefs.legendOpen = !prefs.legendOpen;
  savePref('legendOpen');
  renderLegend();
});

// ---------------------------------------------------------------------------
// Filters panel
// ---------------------------------------------------------------------------

function setFilters(patch) {
  prefs.filters = { ...prefs.filters, ...patch };
  savePref('filters');
  update();
  // In 7-day mode the red-list choice decides what is searched for.
  if (prefs.source === 'week' && 'redlist' in patch) scheduleWeekSearch();
}

let weekTimer = null;
function scheduleWeekSearch() {
  clearTimeout(weekTimer);
  weekTimer = setTimeout(() => refreshWeek(), 700); // wait for a few quick taps
}

const chip = (attrs, label, on, role = null) =>
  `<button type="button" class="chip" ${role ? `role="${role}" aria-checked="${on}"` : `aria-pressed="${on}"`} ${attrs}>${label}</button>`;

const SOURCES = [
  { key: 'live', label: 'Seneste døgn' },
  { key: 'week', label: `Sidste ${WEEK_DAYS} dage` },
];

function setSource(source) {
  prefs.source = source;
  savePref('source');
  document.body.dataset.source = source;
  update();
  if (source === 'week') refreshWeek();
}

function renderFilterPanel() {
  const f = prefs.filters;
  const all = dataset();
  $('#source-chips').innerHTML = SOURCES.map((x) => chip(`data-source="${x.key}"`, esc(x.label), prefs.source === x.key, 'radio')).join('');
  $('#source-hint').textContent = prefs.source === 'week'
    ? `Søger i arter.dk efter fund fra de sidste ${WEEK_DAYS} dage i de valgte rødlistekategorier (ingen valgt = RE–NT) og alle fund af dine favoritarter.`
    : 'Det seneste døgns fund (op til 250) fra arter.dk’s liveliste.';
  $('#sort-chips').innerHTML = SORTS.map((s) => chip(`data-sort="${s.key}"`, esc(s.label), prefs.sort === s.key, 'radio')).join('');

  const counts = new Map();
  all.forEach((x) => counts.set(x.redlist.key, (counts.get(x.redlist.key) ?? 0) + 1));
  $('#redlist-chips').innerHTML = REDLIST.map((r) => chip(
    `data-redlist="${r.key}"`,
    `<span class="swatch" style="background:${r.color}"></span>${esc(r.code === '–' ? 'Ukendt' : `${r.code} ${r.da}`)} <span aria-label="${counts.get(r.key) ?? 0} fund">(${counts.get(r.key) ?? 0})</span>`,
    f.redlist.includes(r.key),
  )).join('');
  $('[data-preset="redlisted"]').setAttribute('aria-pressed', String(isOnlyRedListed(f)));
  $('[data-preset="all-redlist"]').setAttribute('aria-pressed', String(f.redlist.length === 0));
  $('#fav-only-chip').setAttribute('aria-pressed', String(f.favOnly));
  $('#fav-filter-hint').textContent = !favourites.count
    ? 'Du har ingen favoritarter endnu.'
    : `${favourites.count === 1 ? '1 favoritart' : `${favourites.count} favoritarter`}, ${all.filter(isFav).length} fund af dem her.`;

  const groupCounts = new Map();
  all.forEach((x) => groupCounts.set(x.group, (groupCounts.get(x.group) ?? 0) + 1));
  $('#group-chips').innerHTML = Object.entries(SPECIES_GROUPS)
    .filter(([id]) => groupCounts.has(Number(id)) || f.groups.includes(Number(id)))
    .map(([id, name]) => chip(`data-group="${id}"`, `${esc(name)} (${groupCounts.get(Number(id)) ?? 0})`, f.groups.includes(Number(id))))
    .join('');

  $('#window-chips').innerHTML = WINDOWS.map((w) => chip(`data-window="${w.key}"`, esc(w.label), f.window === w.key, 'radio')).join('');
  $('#radius-chips').innerHTML = RADII.map((km) => chip(`data-radius="${km ?? ''}"`, km == null ? 'Alle' : `${km} km`, f.radiusKm === km, 'radio')).join('');
  $('#radius-hint').hidden = !!locator.position;
}

$('#btn-filters').addEventListener('click', () => {
  renderFilterPanel();
  $('#filters').showModal();
});

$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.type === 'submit') return;
  const f = prefs.filters;
  if (b.dataset.source) {
    setSource(b.dataset.source);
  } else if (b.dataset.sort) {
    prefs.sort = b.dataset.sort;
    savePref('sort');
    update();
  } else if (b.dataset.redlist) {
    const k = b.dataset.redlist;
    setFilters({ redlist: f.redlist.includes(k) ? f.redlist.filter((x) => x !== k) : [...f.redlist, k] });
  } else if (b.dataset.preset === 'redlisted') {
    setFilters({ redlist: [...RED_LISTED_KEYS] });
  } else if (b.dataset.preset === 'all-redlist') {
    setFilters({ redlist: [] });
  } else if (b.dataset.preset === 'fav-only') {
    setFilters({ favOnly: !f.favOnly });
  } else if (b.dataset.open === 'favourites') {
    openFavourites();
    return;
  } else if (b.dataset.group) {
    const g = Number(b.dataset.group);
    setFilters({ groups: f.groups.includes(g) ? f.groups.filter((x) => x !== g) : [...f.groups, g] });
  } else if (b.dataset.window) {
    setFilters({ window: b.dataset.window });
  } else if ('radius' in b.dataset) {
    setFilters({ radiusKm: b.dataset.radius === '' ? null : Number(b.dataset.radius) });
    if (!locator.position) locator.start();
  } else if (b.id === 'filters-reset') {
    prefs.filters = defaultFilters();
    savePref('filters');
    update();
    if (prefs.source === 'week') scheduleWeekSearch();
  } else {
    return;
  }
  renderFilterPanel();
});

$('#quick-week').addEventListener('click', () => setSource(prefs.source === 'week' ? 'live' : 'week'));

$('#quick-redlisted').addEventListener('click', () => {
  setFilters({ redlist: isOnlyRedListed(prefs.filters) ? [] : [...RED_LISTED_KEYS] });
});

// ---------------------------------------------------------------------------
// Favourite species
// ---------------------------------------------------------------------------

const fav = { results: [], query: '', abort: null, timer: null };

function favItemHtml(s) {
  const on = favourites.has(s.scientificName);
  const name = s.vernacularName ?? s.scientificName;
  const meta = [s.groupName].filter(Boolean).map(esc).join(' · ');
  return `<li class="fav-item">
    <span class="fav-name">
      <strong>${esc(name)}</strong>${s.redlist?.redListed ? ` ${badge(s.redlist)}` : ''}
      ${s.vernacularName ? `<span class="fav-sci">${esc(s.scientificName)}</span>` : ''}
      ${meta ? `<span class="fav-meta">${meta}</span>` : ''}
    </span>
    <button type="button" class="fav-toggle" data-fav="${esc(speciesKey(s.scientificName))}" aria-pressed="${on}"
      aria-label="${esc(on ? `Fjern ${name} fra favoritarter` : `Tilføj ${name} som favoritart`)}">
      <svg aria-hidden="true"><use href="#i-heart"/></svg>
    </button>
  </li>`;
}

function renderFavourites() {
  const mine = favourites.list();
  $('#fav-results').innerHTML = fav.results.map(favItemHtml).join('');
  $('#fav-mine').innerHTML = mine.map(favItemHtml).join('');
  $('#fav-empty').hidden = mine.length > 0;
  $('#settings-favourites').textContent = mine.length ? `Vælg favoritarter (${mine.length})` : 'Vælg favoritarter';
}

function openFavourites() {
  $('#fav-search').value = '';
  fav.results = [];
  fav.query = '';
  $('#fav-search-status').hidden = true;
  renderFavourites();
  $('#favourites').showModal();
}

function favStatus(text) {
  $('#fav-search-status').textContent = text;
  $('#fav-search-status').hidden = !text;
}

async function searchFavourites(query) {
  fav.abort?.abort();
  fav.query = query;
  if (query.length < 2) {
    fav.results = [];
    favStatus('');
    renderFavourites();
    return;
  }
  fav.abort = new AbortController();
  favStatus('Søger i arter.dk…');
  try {
    const results = await searchSpecies(query, { signal: fav.abort.signal });
    if (fav.query !== query) return;
    fav.results = results;
    favStatus(results.length ? '' : 'Ingen arter fundet.');
  } catch (err) {
    if (err.name === 'AbortError') return;
    fav.results = [];
    favStatus(err.message || 'Kunne ikke søge.');
  }
  renderFavourites();
}

$('#fav-search').addEventListener('input', (e) => {
  clearTimeout(fav.timer);
  fav.timer = setTimeout(() => searchFavourites(e.target.value.trim()), 350);
});
// Enter would submit (and close) the dialog's form: search at once instead.
$('#fav-search').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  clearTimeout(fav.timer);
  searchFavourites(e.target.value.trim());
  e.target.blur();
});

$('#favourites').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fav]');
  if (!b) return;
  const key = b.dataset.fav;
  const s = [...fav.results, ...favourites.list()].find((x) => speciesKey(x.scientificName) === key);
  if (s) favourites.toggle(s);
});

$('#settings-favourites').addEventListener('click', openFavourites);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function openSettings() {
  $('#ors-key').value = settings.orsKey;
  $('#ors-url').value = settings.orsUrl;
  $('#ors-url').placeholder = DEFAULT_ORS_URL;
  $('#ortho-key').value = settings.orthoKey;
  $('#alert-km').innerHTML = ALERT_RADII.map((km) => `<option value="${km ?? ''}">${km == null ? 'Fra' : `${km} km`}</option>`).join('');
  $('#alert-km').value = settings.alertKm == null ? '' : String(settings.alertKm);
  $('#fav-alert-km').innerHTML = FAV_ALERT_RADII
    .map((km) => `<option value="${km ?? ''}">${km == null ? 'Fra' : km === 'all' ? 'Hele Danmark' : `Inden for ${km} km`}</option>`).join('');
  $('#fav-alert-km').value = settings.favAlertKm == null ? '' : String(settings.favAlertKm);
  renderFavourites();
  $('#settings').showModal();
}
$('#btn-settings').addEventListener('click', openSettings);

// Save on submit (the "Gem" button). Submit fires reliably and at once,
// unlike the dialog's close event; Escape closes without saving.
$('#settings-form').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'save') return;
  const orthoBefore = settings.orthoKey;
  settings.orsKey = $('#ors-key').value.trim();
  settings.orsUrl = $('#ors-url').value.trim();
  settings.orthoKey = $('#ortho-key').value.trim();
  settings.alertKm = $('#alert-km').value === '' ? null : Number($('#alert-km').value);
  const favKm = $('#fav-alert-km').value;
  settings.favAlertKm = favKm === '' ? null : favKm === 'all' ? 'all' : Number(favKm);
  ['orsKey', 'orsUrl', 'orthoKey'].forEach((k) => (settings[k] ? store.save(k, settings[k]) : store.remove(k)));
  store.save('alertKm', settings.alertKm);
  store.save('favAlertKm', settings.favAlertKm);
  if (settings.orthoKey !== orthoBefore) map.setOrthoKey(settings.orthoKey);
  details.refreshPosition();
  toast('Indstillinger gemt');
});

$('#settings-clear').addEventListener('click', () => {
  if (!window.confirm('Slette nøgler, filtre, gemte fund og favoritarter på denne telefon?')) return;
  store.clearAll();
  window.location.reload();
});

// ---------------------------------------------------------------------------
// Lifecycle: poll only while visible
// ---------------------------------------------------------------------------

let pollTimer = null;
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => refresh(), POLL_MS);
}
function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    locator.start();
    if (!state.fetchedAt || Date.now() - state.fetchedAt.getTime() >= POLL_MS || state.error) refresh();
    startPolling();
  } else {
    stopPolling();
    locator.stop();
  }
});
window.addEventListener('online', () => refresh());
window.addEventListener('offline', () => renderBanner());

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

renderLegend();
document.body.dataset.source = prefs.source;
setView(prefs.view);
if (restoreCache()) update();
refresh();
startPolling();
locator.start();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* app works without it */ });
  });
}
