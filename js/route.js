// Routing: in-app routes via openrouteservice, and hand-off to the
// open-source navigation apps CoMaps and OsmAnd.

// HeiGIT moved openrouteservice from api.openrouteservice.org (shut down
// 2026-11-24) to api.heigit.org/openrouteservice. A self-hosted
// openrouteservice can be set in Settings instead.
export const DEFAULT_ORS_URL = 'https://api.heigit.org/openrouteservice';

export const MODES = [
  { key: 'foot', label: 'Gå', ors: 'foot-walking', comaps: 'pedestrian' },
  { key: 'bike', label: 'Cykel', ors: 'cycling-regular', comaps: 'bicycle' },
  { key: 'car', label: 'Bil', ors: 'driving-car', comaps: 'vehicle' },
];
export const modeByKey = (k) => MODES.find((m) => m.key === k) ?? MODES[0];

export const APP_STORE = {
  comaps: 'https://apps.apple.com/app/comaps/id6747180809',
  osmand: 'https://apps.apple.com/app/id934850257',
};

export class RouteError extends Error {}

/** Returns { geojson, distance (m), duration (s) }. */
export async function fetchRoute({ baseUrl, key, mode, from, to, signal }) {
  const base = (baseUrl || DEFAULT_ORS_URL).replace(/\/+$/, '');
  const url = `${base}/v2/directions/${modeByKey(mode).ors}/geojson`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        Authorization: key,
        'Content-Type': 'application/json',
        Accept: 'application/json, application/geo+json',
      },
      body: JSON.stringify({
        coordinates: [[from.lon, from.lat], [to.lon, to.lat]],
        instructions: false,
        // -1: snap to the nearest road or path however far away it is, since
        // many finds are off-road. The route then ends at that point.
        radiuses: [-1, -1],
      }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new RouteError('Kunne ikke forbinde til ruteserveren.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // handled below
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new RouteError('Ruteserveren afviste nøglen. Tjek den under Indstillinger.');
    if (res.status === 429) throw new RouteError('Dagens gratis rutekvote er brugt op. Prøv igen senere.');
    const code = data?.error?.code;
    if (code === 2004) throw new RouteError('Fundet er for langt væk til en rute med denne transportform.');
    if (code === 2009 || code === 2010) throw new RouteError('Der blev ikke fundet en rute til fundet.');
    throw new RouteError(`Ruteserveren svarede med fejl ${res.status}.`);
  }
  const feature = data?.features?.[0];
  const summary = feature?.properties?.summary;
  if (!feature || !summary) throw new RouteError('Ruteserveren sendte et svar, appen ikke kan læse.');
  return { geojson: data, distance: summary.distance ?? 0, duration: summary.duration ?? 0 };
}

// CoMaps URL API (parser in comaps libs/map/mwm_url.cpp, prefixes in libs/ge0/parser.hpp):
//   cm://route?sll=LAT,LON&saddr=NAME&dll=LAT,LON&daddr=NAME&type=pedestrian|bicycle|vehicle|transit
// CoMaps also registers Organic Maps' om:// scheme on iOS but does not parse
// it, so om:// links open the app without a target. All five route parameters
// are required in that order, so a route needs my position. Without it, show
// the point (cm://map, ll before n) and route from there.
export function coMapsUrl(find, mode, pos) {
  const name = encodeURIComponent(find.displayName);
  if (pos) {
    return `cm://route?sll=${pos.lat},${pos.lon}&saddr=${encodeURIComponent('Min position')}` +
      `&dll=${find.lat},${find.lon}&daddr=${name}&type=${modeByKey(mode).comaps}`;
  }
  return `cm://map?ll=${find.lat},${find.lon}&n=${name}`;
}

// OsmAnd for iOS (OsmAnd-iOS Sources/Helpers/DeepLinkManager/DeepLinkParser.swift):
//   osmandmaps://navigate?lat=LAT&lon=LON&title=NAME
// starts navigation from the current position with OsmAnd's active profile.
export const osmandUrl = (find) =>
  `osmandmaps://navigate?lat=${find.lat}&lon=${find.lon}&title=${encodeURIComponent(find.displayName)}`;

// Web fallback (and universal link) for OsmAnd: https://osmand.net/map/navigate
export const osmandWebUrl = (find, mode) =>
  `https://osmand.net/map/navigate?end=${find.lat},${find.lon}&profile=${{ foot: 'pedestrian', bike: 'bicycle', car: 'car' }[mode] ?? 'pedestrian'}`;

/**
 * Open a custom-scheme URL. iOS gives no error event when the app is not
 * installed, so if the page is still visible after a moment, call onFail.
 */
export function openAppUrl(url, onFail) {
  let left = false;
  const onHide = () => { if (document.visibilityState === 'hidden') left = true; };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onHide);
  window.location.href = url;
  setTimeout(() => {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onHide);
    if (!left && document.visibilityState === 'visible') onFail();
  }, 1800);
}
