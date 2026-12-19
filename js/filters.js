// Sorting and filtering, shared by the map and the list.
import { REDLIST } from './arterApi.js';

export const SORTS = [
  { key: 'redlist', label: 'Rødliste' },
  { key: 'newest', label: 'Nyeste først' },
  { key: 'nearest', label: 'Nærmeste først' },
];

export const WINDOWS = [
  { key: 'all', label: 'Alle hentede', hours: null },
  { key: '1', label: 'Seneste time', hours: 1 },
  { key: '6', label: '6 timer', hours: 6 },
  { key: '24', label: '24 timer', hours: 24 },
  { key: 'since', label: 'Siden sidst', hours: null }, // reported since the previous visit
];

export const RADII = [null, 2, 5, 10, 25, 50];

export const RED_LISTED_KEYS = REDLIST.filter((r) => r.redListed).map((r) => r.key);

// An empty list means "no filter" for both red-list status and species group.
export const defaultFilters = () => ({ redlist: [], groups: [], window: 'all', radiusKm: null, favOnly: false });

export const findTime = (f) => f.observedAt ?? f.recordedAt;

export function isOnlyRedListed(filters) {
  const s = new Set(filters.redlist);
  return s.size === RED_LISTED_KEYS.length && RED_LISTED_KEYS.every((k) => s.has(k));
}

export function isFiltered(filters) {
  return filters.redlist.length > 0 || filters.groups.length > 0 || filters.window !== 'all' || filters.radiusKm != null
    || filters.favOnly;
}

/**
 * dist: (find) => metres or null; isFav: (find) => true for a favourite
 * species; isUnseen: (find) => true if reported since the previous visit.
 */
export function applyFilters(finds, filters, { dist, isFav, isUnseen }, now = Date.now()) {
  const red = filters.redlist.length ? new Set(filters.redlist) : null;
  const groups = filters.groups.length ? new Set(filters.groups) : null;
  const hours = WINDOWS.find((w) => w.key === filters.window)?.hours ?? null;
  const since = hours ? now - hours * 3600e3 : null;
  const maxM = filters.radiusKm != null ? filters.radiusKm * 1000 : null;
  return finds.filter((f) => {
    if (filters.favOnly && !isFav(f)) return false;
    if (filters.window === 'since' && !isUnseen(f)) return false;
    if (red && !red.has(f.redlist.key)) return false;
    if (groups && !groups.has(f.group)) return false;
    if (since != null && !(findTime(f)?.getTime() >= since)) return false;
    if (maxM != null) {
      const d = dist(f);
      if (d == null || d > maxM) return false; // app.js drops the radius while the position is unknown
    }
    return true;
  });
}

const newestFirst = (a, b) => (findTime(b)?.getTime() ?? 0) - (findTime(a)?.getTime() ?? 0);

export function sortFinds(finds, sort, dist) {
  const list = [...finds];
  if (sort === 'nearest') {
    list.sort((a, b) => (dist(a) ?? Infinity) - (dist(b) ?? Infinity) || newestFirst(a, b));
  } else if (sort === 'newest') {
    list.sort(newestFirst);
  } else {
    // Most threatened first (RE → … → Unknown), newest first within each category.
    list.sort((a, b) => a.redlist.rank - b.redlist.rank || newestFirst(a, b));
  }
  return list;
}
