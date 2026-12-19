// Highlights red-listed finds that appear near me, and finds of favourite
// species (anywhere or near me), that appear while the app is open.
// Only finds that are new since the first live fetch of this session count,
// so opening the app does not raise alerts for everything already loaded.
import * as fmt from './format.js';
import { bearing } from './geo.js';
import { badge } from './details.js';

const { esc } = fmt;

export const ALERT_RADII = [null, 2, 5, 10, 25, 50]; // km; null = off
export const DEFAULT_ALERT_KM = 10;
export const FAV_ALERT_RADII = ['all', 2, 5, 10, 25, 50, null]; // 'all' = all of Denmark; null = off
export const DEFAULT_FAV_ALERT_KM = 'all';

export class NewFindAlerts {
  /** ctx: { el, dist(find), getPosition(), isFav(find), onOpen(find), onChange() } */
  constructor(ctx) {
    this.ctx = ctx;
    this.el = ctx.el;
    this.seen = null; // Set of find ids known so far; null until the first live fetch
    this.newIds = new Set(); // highlighted (pulsing) finds
    this.queue = []; // finds waiting in the alert card, most threatened first
    this.el.addEventListener('click', (e) => {
      if (e.target.closest('[data-alert="close"]')) this.dismissAll();
      else if (e.target.closest('[data-alert="open"]') && this.queue[0]) this.ctx.onOpen(this.queue[0]);
    });
  }

  isNew(id) {
    return this.newIds.has(id);
  }

  // Favourites first, then the most threatened.
  #order = (a, b) => Number(this.ctx.isFav(b)) - Number(this.ctx.isFav(a)) || a.redlist.rank - b.redlist.rank;

  /** Call after every successful live fetch. redlistKm and favKm: km, null = off; favKm 'all' = anywhere. */
  check(finds, { redlistKm, favKm }) {
    if (this.seen == null) {
      this.seen = new Set(finds.map((f) => f.id));
      return;
    }
    const fresh = finds.filter((f) => !this.seen.has(f.id));
    fresh.forEach((f) => this.seen.add(f.id));
    const within = (f, km) => {
      const d = this.ctx.dist(f);
      return d != null && d <= km * 1000;
    };
    const near = fresh
      .filter((f) => (this.ctx.isFav(f) && favKm != null && (favKm === 'all' || within(f, favKm)))
        || (f.redlist.redListed && redlistKm != null && within(f, redlistKm)))
      .sort(this.#order);
    if (!near.length) return;
    near.forEach((f) => this.newIds.add(f.id));
    this.queue = [...near, ...this.queue.filter((q) => !near.some((n) => n.id === q.id))].sort(this.#order);
    this.render();
    this.ctx.onChange();
  }

  /** The user opened this find: stop highlighting it. */
  seenFind(id) {
    const had = this.newIds.delete(id);
    const before = this.queue.length;
    this.queue = this.queue.filter((f) => f.id !== id);
    if (had || before !== this.queue.length) {
      this.render();
      this.ctx.onChange();
    }
  }

  dismissAll() {
    this.queue = [];
    this.newIds.clear();
    this.render();
    this.ctx.onChange();
  }

  /** Re-render distances, e.g. after moving. */
  render() {
    const f = this.queue[0];
    if (!f) {
      this.el.hidden = true;
      this.el.innerHTML = '';
      return;
    }
    const pos = this.ctx.getPosition();
    const d = this.ctx.dist(f);
    const where = pos && d != null
      ? `${fmt.distance(d)} mod ${fmt.compass(bearing(pos.lat, pos.lon, f.lat, f.lon))}`
      : '';
    const more = this.queue.length > 1 ? ` · +${this.queue.length - 1} flere` : '';
    const fav = this.ctx.isFav(f);
    const heart = fav ? '<svg class="fav-mark" aria-hidden="true"><use href="#i-heart"/></svg>' : '';
    this.el.innerHTML = `
      <button type="button" class="alert-main" data-alert="open">
        <span class="alert-kicker">${fav ? 'Nyt fund af en favoritart' : 'Nyt rødlistet fund nær dig'}${esc(more)}</span>
        <span class="alert-title">${badge(f.redlist)} <span>${heart}${esc(f.displayName)}</span></span>
        <span class="alert-meta">${esc([where, fmt.relative(f.observedAt ?? f.recordedAt)].filter(Boolean).join(' · '))}</span>
      </button>
      <button type="button" class="icon-btn" data-alert="close" aria-label="Luk besked om nye fund">
        <svg aria-hidden="true"><use href="#i-close"/></svg>
      </button>`;
    this.el.hidden = false;
  }
}
