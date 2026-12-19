// Danish formatting of times, distances and directions.

const TZ = 'Europe/Copenhagen';

const dateTimeFmt = new Intl.DateTimeFormat('da-DK', {
  timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
const dateTimeYearFmt = new Intl.DateTimeFormat('da-DK', {
  timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const timeFmt = new Intl.DateTimeFormat('da-DK', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const yearFmt = new Intl.DateTimeFormat('da-DK', { timeZone: TZ, year: 'numeric' });
const relFmt = new Intl.RelativeTimeFormat('da', { numeric: 'auto' });
const dec1 = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const dec0 = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 });

/** "18. dec. kl. 10.42" (year added when not this year). */
export function dateTime(d) {
  if (!d) return '–';
  const sameYear = yearFmt.format(d) === yearFmt.format(new Date());
  return (sameYear ? dateTimeFmt : dateTimeYearFmt).format(d);
}

/** "12.34" in Danish time. */
export const clock = (d) => (d ? timeFmt.format(d) : '–');

const dayFmt = new Intl.DateTimeFormat('da-DK', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** "kl. 18.40" today, "i går kl. 18.40", otherwise "17. dec. 18.40". */
export function when(d, now = new Date()) {
  if (!d) return '';
  const day = (x) => dayFmt.format(x);
  if (day(d) === day(now)) return `kl. ${clock(d)}`;
  if (day(d) === day(new Date(now.getTime() - 864e5))) return `i går kl. ${clock(d)}`;
  return dateTime(d);
}

/** "for 3 timer siden", "for 5 minutter siden", "lige nu". */
export function relative(d, now = Date.now()) {
  if (!d) return '';
  const sec = Math.round((d.getTime() - now) / 1000);
  const abs = Math.abs(sec);
  if (abs < 60) return 'lige nu';
  if (abs < 3600) return relFmt.format(Math.round(sec / 60), 'minute');
  if (abs < 86400) return relFmt.format(Math.round(sec / 3600), 'hour');
  return relFmt.format(Math.round(sec / 86400), 'day');
}

/** Short form for list rows: "3 t", "25 min", "2 d". */
export function ago(d, now = Date.now()) {
  if (!d) return '';
  const min = Math.max(0, Math.round((now - d.getTime()) / 60000));
  if (min < 1) return 'nu';
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} t`;
  return `${Math.round(h / 24)} d`;
}

/** "350 m", "4,2 km", "42 km". */
export function distance(m) {
  if (m == null) return '';
  if (m < 1000) return `${dec0.format(Math.round(m / 10) * 10)} m`;
  if (m < 10000) return `${dec1.format(m / 1000)} km`;
  return `${dec0.format(m / 1000)} km`;
}

/** "28 min", "1 t 5 min". */
export function duration(s) {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} t ${rest} min` : `${h} t`;
}

const COMPASS = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
const COMPASS_LONG = ['nord', 'nordøst', 'øst', 'sydøst', 'syd', 'sydvest', 'vest', 'nordvest'];
const compassIndex = (deg) => Math.round((((deg % 360) + 360) % 360) / 45) % 8;
export const compass = (deg) => COMPASS[compassIndex(deg)];
export const compassLong = (deg) => COMPASS_LONG[compassIndex(deg)];

/** Coordinates as "56.643405, 9.809513": dot decimals paste into any map app. */
export const coords = (lat, lon) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;

export const metres = (m) => `${dec0.format(m)} m`;

/** Escape text for use inside innerHTML templates. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
