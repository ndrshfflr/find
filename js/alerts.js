// Highlights red-listed finds that appear near me while the app is open.
// Only finds that are new since the first live fetch of this session count,
// so opening the app does not raise alerts for everything already loaded.
import * as fmt from './format.js';
import { bearing } from './geo.js';
import { badge } from './details.js';

const { esc } = fmt;

export const ALERT_RADII = [null, 2, 5, 10, 25, 50]; // km; null = off
export const DEFAULT_ALERT_KM = 10;

export class NewFindAlerts {
  /** ctx: { el, dist(find), getPosition(), onOpen(find), onChange() } */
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

  /** Call after every successful live fetch. */
  check(finds, radiusKm) {
    if (this.seen == null) {
      this.seen = new Set(finds.map((f) => f.id));
      return;
    }
    const fresh = finds.filter((f) => !this.seen.has(f.id));
    fresh.forEach((f) => this.seen.add(f.id));
    if (!radiusKm) return;
    const near = fresh
      .filter((f) => f.redlist.redListed)
      .filter((f) => {
        const d = this.ctx.dist(f);
        return d != null && d <= radiusKm * 1000;
      })
      .sort((a, b) => a.redlist.rank - b.redlist.rank);
    if (!near.length) return;
    near.forEach((f) => this.newIds.add(f.id));
    this.queue = [...near, ...this.queue.filter((q) => !near.some((n) => n.id === q.id))]
      .sort((a, b) => a.redlist.rank - b.redlist.rank);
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
    this.el.innerHTML = `
      <button type="button" class="alert-main" data-alert="open">
        <span class="alert-kicker">Nyt rødlistet fund nær dig${esc(more)}</span>
        <span class="alert-title">${badge(f.redlist)} <span>${esc(f.displayName)}</span></span>
        <span class="alert-meta">${esc([where, fmt.relative(f.observedAt ?? f.recordedAt)].filter(Boolean).join(' · '))}</span>
      </button>
      <button type="button" class="icon-btn" data-alert="close" aria-label="Luk besked om nye fund">
        <svg aria-hidden="true"><use href="#i-close"/></svg>
      </button>`;
    this.el.hidden = false;
  }
}
