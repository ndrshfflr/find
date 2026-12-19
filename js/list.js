// List view: one row per find, plus pull-to-refresh.
import { imageVariant } from './arterApi.js';
import * as fmt from './format.js';
import { findTime } from './filters.js';
import { badge } from './details.js';

const { esc } = fmt;

export class FindList {
  /** ctx: { el, items, empty, onSelect(find), onRefresh(), dist(find), isNew(id), isFav(find), isUnseen(find) } */
  constructor(ctx) {
    this.ctx = ctx;
    this.finds = [];
    this.byId = new Map();
    ctx.items.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-id]');
      if (btn) this.ctx.onSelect(this.byId.get(Number(btn.dataset.id)));
    });
    this.#bindPullToRefresh();
  }

  render(finds) {
    this.finds = finds;
    this.byId = new Map(finds.map((f) => [f.id, f]));
    const now = Date.now();
    this.ctx.items.innerHTML = finds.map((f) => this.#row(f, now)).join('');
    this.ctx.empty.hidden = finds.length > 0;
  }

  /** Cheap update of the distance column when my position changes. */
  updateDistances() {
    this.ctx.items.querySelectorAll('[data-dist]').forEach((el) => {
      const d = this.ctx.dist(this.byId.get(Number(el.dataset.dist)));
      el.textContent = d != null ? fmt.distance(d) : '';
    });
  }

  #row(f, now) {
    const thumb = f.imageUrl
      ? `<img class="thumb" src="${esc(imageVariant(f.imageUrl, 'small'))}" alt="" loading="lazy" decoding="async" width="64" height="64">`
      : '<span class="thumb none">Intet billede</span>';
    const d = this.ctx.dist(f);
    const t = findTime(f);
    const sci = f.vernacularName && f.scientificName ? `<span class="row-sci">${esc(f.scientificName)}</span>` : '';
    const fav = this.ctx.isFav?.(f);
    const heart = fav ? '<svg class="fav-mark" role="img" aria-label="Favoritart"><use href="#i-heart"/></svg>' : '';
    return `<li><button type="button" class="row${fav ? ' fav' : ''}" data-id="${f.id}">
      ${thumb}
      <span class="row-main">
        <span class="row-title"><span>${heart}${esc(f.displayName)}</span>${badge(f.redlist)}${this.#newTag(f)}</span>
        ${sci}
        <span class="row-meta">
          <span>${esc(f.groupName)}</span>
          <span data-dist="${f.id}">${d != null ? esc(fmt.distance(d)) : ''}</span>
          <span title="${esc(fmt.dateTime(t))}">${esc(fmt.ago(t, now))} siden</span>
        </span>
      </span>
    </button></li>`;
  }

  // Filled "Ny": a new-find alert; outlined "Ny": reported since the previous visit.
  #newTag(f) {
    if (this.ctx.isNew?.(f.id)) return '<span class="new-tag">Ny</span>';
    if (this.ctx.isUnseen?.(f)) return '<span class="unseen-tag" title="Nyt siden sidst">Ny</span>';
    return '';
  }

  #bindPullToRefresh() {
    const el = this.ctx.el;
    const ptr = el.querySelector('.ptr');
    const label = ptr.querySelector('span');
    const threshold = 70;
    let startY = null;
    let pull = 0;

    el.addEventListener('touchstart', (e) => {
      startY = el.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      pull = 0;
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
      if (startY == null) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || el.scrollTop > 0) { pull = 0; ptr.style.height = '0px'; return; }
      pull = Math.min(110, dy * 0.5);
      ptr.style.transition = 'none';
      ptr.style.height = `${pull}px`;
      label.textContent = pull >= threshold ? 'Slip for at opdatere' : 'Træk for at opdatere';
    }, { passive: true });

    el.addEventListener('touchend', () => {
      ptr.style.transition = '';
      if (startY != null && pull >= threshold) {
        label.textContent = 'Opdaterer…';
        ptr.style.height = '40px';
        Promise.resolve(this.ctx.onRefresh()).finally(() => { ptr.style.height = '0px'; });
      } else {
        ptr.style.height = '0px';
      }
      startY = null;
      pull = 0;
    });
  }
}
