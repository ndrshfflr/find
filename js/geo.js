// Geometry helpers and the device-location watcher.

const R = 6371008.8; // mean Earth radius in metres
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Initial bearing from point 1 to point 2, degrees clockwise from north. */
export function bearing(lat1, lon1, lat2, lon2) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Watches the device position while started.
 * state: 'idle' | 'waiting' | 'ok' | 'denied' | 'unavailable'
 */
export class LocationWatcher {
  constructor(onChange) {
    this.onChange = onChange;
    this.position = null;
    this.state = 'idle';
    this.watchId = null;
  }

  start() {
    if (mockLocation(this)) return;
    if (!('geolocation' in navigator)) {
      this.#set('unavailable');
      return;
    }
    if (this.watchId != null || this.state === 'denied') return;
    if (this.state !== 'ok') this.#set('waiting');
    this.watchId = navigator.geolocation.watchPosition(
      (p) => {
        this.position = {
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          accuracy: p.coords.accuracy,
          at: p.timestamp,
        };
        this.#set('ok');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          this.stop();
          this.position = null;
          this.#set('denied');
        } else if (!this.position) {
          this.#set('unavailable');
        }
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 },
    );
  }

  stop() {
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  /** Try again after a denial (e.g. the user changed the setting). */
  retry() {
    if (this.state === 'denied' || this.state === 'unavailable') this.state = 'idle';
    this.stop();
    this.start();
  }

  #set(state) {
    this.state = state;
    this.onChange(this.position, state);
  }
}

// Local testing only: on localhost, ?mockpos=56.15,10.2 fakes a position and
// ?mockpos=denied fakes a refused permission. Ignored on any other host.
function mockLocation(watcher) {
  const host = window.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return false;
  const v = new URLSearchParams(window.location.search).get('mockpos');
  if (!v) return false;
  setTimeout(() => {
    if (v === 'denied') {
      watcher.position = null;
      watcher.state = 'denied';
    } else {
      const [lat, lon] = v.split(',').map(Number);
      watcher.position = { lat, lon, accuracy: 30, at: Date.now() };
      watcher.state = 'ok';
    }
    watcher.onChange(watcher.position, watcher.state);
  }, 300);
  return true;
}
