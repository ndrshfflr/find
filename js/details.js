// Contents of the bottom sheet for one find: shows the live-feed data at
// once, then fills in the rest from the details endpoint.
import { fetchRecordDetails, findPageUrl, imageVariant } from './arterApi.js';
import * as fmt from './format.js';
import { distanceM, bearing } from './geo.js';
import { MODES, APP_STORE, coMapsUrl, osmandUrl, osmandWebUrl, openAppUrl } from './route.js';

const { esc } = fmt;

export function badge(r, big = false) {
  return `<span class="badge${big ? ' big' : ''}" style="background:${r.color};color:${r.ink}">${esc(r.code)}${big ? ` · ${esc(r.da)}` : ''}</span>`;
}

const row = (label, value) => (value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '');

export async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

export class DetailsView {
  /**
   * ctx: { body, lightbox, toast(html), getPosition(), getLocationState(),
   *        getOrsKey(), getMode(), setMode(key), onDetails(find, details),
   *        onInAppRoute(find, mode), openSettings(), isSaved(id),
   *        toggleSaved(find, details), getStoredDetails(id),
   *        isFavourite(find), toggleFavourite(find, details) }
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.body = ctx.body;
    this.find = null;
    this.details = null;
    this.routeOpen = false;
    this.token = 0;
    this.body.addEventListener('click', (e) => this.#onClick(e));
  }

  async show(find, { openRoute = false } = {}) {
    const token = ++this.token;
    this.find = find;
    this.details = null;
    this.error = null;
    this.routeOpen = openRoute;
    this.#render();
    this.body.scrollTop = 0;
    try {
      const details = await fetchRecordDetails(find.id);
      if (token !== this.token) return;
      this.details = details;
      this.ctx.onDetails?.(find, details);
    } catch (err) {
      if (token !== this.token) return;
      // A saved find keeps a copy of its details for offline use.
      this.details = this.ctx.getStoredDetails(find.id);
      this.error = this.details
        ? 'Viser gemte detaljer – kunne ikke hente nye fra arter.dk.'
        : err.message || 'Kunne ikke hente detaljer.';
    }
    this.#render();
  }

  clear() {
    this.token++;
    this.find = null;
    this.body.innerHTML = '';
  }

  /** Called when my position moves (panel: false) or when the location
   * permission or settings change (panel: true, re-renders the route panel). */
  refreshPosition({ panel = true } = {}) {
    if (!this.find) return;
    const el = this.body.querySelector('#d-dist');
    if (el) el.outerHTML = this.#distanceHtml();
    const routePanel = panel && this.body.querySelector('.route-panel');
    if (routePanel) routePanel.outerHTML = this.#routePanelHtml();
  }

  // ---------- rendering ----------

  #render() {
    const f = this.find;
    const d = this.details;
    const r = f.redlist;
    const vernacular = d?.vernacularName ?? f.vernacularName;
    const scientific = d?.scientificName ?? f.scientificName;
    const title = vernacular ?? scientific ?? f.displayName;
    const sub = [f.groupName, d?.taxonomicOrder].filter(Boolean).join(' · ');

    this.body.innerHTML = `
      ${this.#photosHtml()}
      <h2 class="d-title" id="d-title">${esc(title)}</h2>
      ${vernacular && scientific ? `<p class="d-sci">${esc(scientific)}</p>` : ''}
      <p class="d-sub">${esc(sub)}</p>
      <div class="d-badges">${badge(r, true)}${this.#favButtonHtml()}</div>
      ${d?.habitatsDirective ? `<p class="d-protect"><strong>Habitatdirektivet:</strong> ${esc(d.habitatsDirective)}</p>` : ''}
      ${d?.protectionOrder ? `<p class="d-protect"><strong>Artsfredningsbekendtgørelsen:</strong> ${esc(d.protectionOrder)}</p>` : ''}
      ${this.#distanceHtml()}
      <div class="d-actions">
        <button type="button" class="btn primary" data-act="route" aria-expanded="${this.routeOpen}">
          <svg aria-hidden="true"><use href="#i-route"/></svg>Rute
        </button>
        ${this.#saveButtonHtml()}
        <a class="btn" href="${esc(findPageUrl(f.id))}" target="_blank" rel="noopener">
          <svg aria-hidden="true"><use href="#i-external"/></svg>arter.dk
        </a>
        <button type="button" class="btn" data-act="copy" aria-label="Kopiér koordinater">
          <svg aria-hidden="true"><use href="#i-copy"/></svg>Kopiér
        </button>
        <button type="button" class="btn" data-act="share">
          <svg aria-hidden="true"><use href="#i-share"/></svg>Del
        </button>
      </div>
      ${this.routeOpen ? this.#routePanelHtml() : ''}
      ${this.#timeHtml()}
      ${this.#placeHtml()}
      ${this.#findHtml()}
      ${this.#speciesHtml()}
      ${this.#statusHtml()}
    `;
  }

  #saveButtonHtml() {
    const saved = this.ctx.isSaved(this.find.id);
    return `<button type="button" class="btn save-btn" data-act="save" aria-pressed="${saved}">
      <svg aria-hidden="true"><use href="#i-star"/></svg>${saved ? 'Gemt' : 'Gem'}
    </button>`;
  }

  #favButtonHtml() {
    if (!this.find.scientificName) return '';
    const fav = this.ctx.isFavourite(this.find);
    return `<button type="button" class="fav-btn" data-act="fav" aria-pressed="${fav}">
      <svg aria-hidden="true"><use href="#i-heart"/></svg>Favoritart
    </button>`;
  }

  /** Re-draw the favourite button, e.g. after the list was edited in its own panel. */
  refreshFavourite() {
    const el = this.find && this.body.querySelector('[data-act="fav"]');
    if (el) el.outerHTML = this.#favButtonHtml();
  }

  #photos() {
    const d = this.details;
    if (d?.media?.length) return d.media;
    const url = this.find.imageUrl;
    return url ? [{ url, medium: imageVariant(url, 'medium'), rightsHolder: null, license: null }] : [];
  }

  #photosHtml() {
    const photos = this.#photos();
    if (!photos.length) return '';
    const items = photos.map((p, i) => {
      const credit = [p.rightsHolder && `© ${p.rightsHolder}`, p.license].filter(Boolean).join(' · ');
      return `<figure class="photo">
        <button type="button" data-act="photo" data-index="${i}" aria-label="Vis billede ${i + 1} i fuld skærm">
          <img src="${esc(p.medium ?? p.url)}" alt="${esc(this.find.displayName)}" loading="${i === 0 ? 'eager' : 'lazy'}" decoding="async">
        </button>
        <figcaption>${esc(credit)}${photos.length > 1 ? ` <span class="photo-count">${i + 1}/${photos.length}</span>` : ''}</figcaption>
      </figure>`;
    });
    return `<div class="photos" aria-label="Billeder">${items.join('')}</div>`;
  }

  #distanceHtml() {
    const pos = this.ctx.getPosition();
    const state = this.ctx.getLocationState();
    const f = this.find;
    let text;
    let label = '';
    if (pos) {
      const m = distanceM(pos.lat, pos.lon, f.lat, f.lon);
      const b = bearing(pos.lat, pos.lon, f.lat, f.lon);
      text = `${fmt.distance(m)} mod ${fmt.compass(b)}`;
      label = `${fmt.distance(m)} mod ${fmt.compassLong(b)} fra dig`;
    } else if (state === 'denied') {
      text = 'Afstand ukendt – appen har ikke adgang til din placering';
    } else if (state === 'waiting') {
      text = 'Finder din placering…';
    } else {
      text = 'Afstand ukendt';
    }
    return `<p class="d-sub" id="d-dist"${label ? ` aria-label="${esc(label)}"` : ''}><strong>${esc(text)}</strong></p>`;
  }

  #routePanelHtml() {
    const f = this.find;
    const pos = this.ctx.getPosition();
    const state = this.ctx.getLocationState();
    const mode = this.ctx.getMode();
    const hasKey = !!this.ctx.getOrsKey();

    const modes = MODES.map((m) => `<button type="button" class="chip" role="radio" aria-checked="${m.key === mode}" data-act="mode" data-mode="${m.key}">${esc(m.label)}</button>`).join('');

    let inApp = '';
    if (hasKey) {
      if (pos) {
        inApp = '<button type="button" class="btn primary" data-act="in-app-route">Vis rute på kortet</button>';
      } else if (state === 'denied') {
        inApp = '<p class="hint">Rute på kortet kræver adgang til din placering. Tillad det i iOS: Indstillinger › Anonymitet & sikkerhed › Lokalitetstjenester › Safari-websteder, og åbn appen igen. Navigationsapps nedenfor virker uden.</p>';
      } else {
        inApp = '<p class="hint">Venter på din placering for at kunne vise ruten på kortet…</p>';
      }
    } else {
      inApp = '<p class="hint">Vil du se ruten på kortet her i appen? <button type="button" class="linkish" data-act="settings">Tilføj en openrouteservice-nøgle</button>.</p>';
    }

    return `<div class="route-panel">
      <h3>Rute til ${esc(f.displayName)}</h3>
      <div class="chips" role="radiogroup" aria-label="Transportform">${modes}</div>
      ${inApp}
      <div class="nav-apps">
        <button type="button" class="btn" data-act="comaps">CoMaps</button>
        <button type="button" class="btn" data-act="osmand">OsmAnd</button>
      </div>
      <p class="hint">${pos ? 'Navigationsapps giver rutevejledning sving for sving.' : 'Navigationsappen finder selv din position.'}
      OsmAnd bruger den profil (gå, cykel, bil), der er valgt i OsmAnd.</p>
    </div>`;
  }

  #timeHtml() {
    const f = this.find;
    const d = this.details;
    const obs = d?.observedAt ?? f.observedAt;
    const rec = d?.recordedAt ?? f.recordedAt;
    return `<section class="d-section"><h3>Tid</h3><dl class="d-list">
      ${obs ? row('Observeret', `${fmt.dateTime(obs)} (${fmt.relative(obs)})`) : ''}
      ${rec ? row('Indrapporteret', `${fmt.dateTime(rec)} (${fmt.relative(rec)})`) : ''}
    </dl></section>`;
  }

  #placeHtml() {
    const f = this.find;
    const d = this.details;
    const lat = d?.lat ?? f.lat;
    const lon = d?.lon ?? f.lon;
    const unc = d?.uncertainty ?? f.uncertainty;
    const blur = d?.blurRadius;
    let note = '';
    if (blur || d?.blurred) {
      note = `<p class="d-note">Placeringen er sløret af arter.dk${blur ? ` (radius ${esc(fmt.metres(blur))})` : ''}, fx fordi arten er følsom. Fundet ligger et sted inden for cirklen.</p>`;
    } else if (unc && unc >= 100) {
      note = `<p class="d-note">Placeringen er omtrentlig: fundet ligger inden for ca. ${esc(fmt.metres(unc))} fra punktet.</p>`;
    }
    return `<section class="d-section"><h3>Sted</h3>
      ${note}
      <dl class="d-list">
        ${row('Lokalitet', d?.locality)}
        ${row('Kommune', f.municipality)}
        ${row('Distrikt', f.district)}
        ${row('Region', f.region)}
        <dt>Koordinater</dt><dd><button type="button" class="linkish" data-act="copy" aria-label="Kopiér koordinater ${esc(fmt.coords(lat, lon))}">${esc(fmt.coords(lat, lon))}</button></dd>
        ${unc ? row('Usikkerhed', `± ${fmt.metres(unc)}`) : ''}
      </dl></section>`;
  }

  #findHtml() {
    const d = this.details;
    if (!d) return '';
    const rows = [
      row('Antal', d.quantity != null ? String(d.quantity) : null),
      row('Køn', d.sex),
      row('Livsstadie', d.lifeStage),
      row('Adfærd', d.behavior),
      row('Tilstand', d.condition),
      row('Habitat', d.habitat),
      row('Substrat', d.substrate),
    ].join('');
    const desc = d.description ? `<p class="d-desc">${esc(d.description)}</p>` : '';
    const eco = d.ecologyDescription ? `<p class="d-desc"><strong>Økologi:</strong> ${esc(d.ecologyDescription)}</p>` : '';
    if (!rows && !desc && !eco) return '';
    return `<section class="d-section"><h3>Fundet</h3>${rows ? `<dl class="d-list">${rows}</dl>` : ''}${desc}${eco}</section>`;
  }

  #speciesHtml() {
    const d = this.details;
    if (!d?.taxonomy?.length && !d?.validation) return '';
    const line = d.taxonomy.map((t) => t.vernacular && t.vernacular !== t.name ? `${t.vernacular} (${t.name})` : t.name).filter(Boolean).join(' › ');
    return `<section class="d-section"><h3>Art</h3><dl class="d-list">
      ${row('Systematik', line)}
      ${row('Validering', d.validation)}
    </dl></section>`;
  }

  #statusHtml() {
    const f = this.find;
    const d = this.details;
    const reporter = d?.reporter ?? f.userName;
    const others = (d?.observers ?? []).filter((n) => n !== reporter);
    const people = `<section class="d-section"><h3>Indrapporteret af</h3><dl class="d-list">
      ${row('Indrapportør', reporter)}
      ${others.length ? row('Observatører', others.join(', ')) : ''}
    </dl></section>`;
    if (this.error) {
      return `${people}<p class="d-note">${esc(this.error)} <button type="button" class="linkish" data-act="retry">Prøv igen</button></p>`;
    }
    return d ? people : `${people}<p class="d-loading">Henter detaljer fra arter.dk…</p>`;
  }

  // ---------- actions ----------

  async #onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el || !this.find) return;
    const f = this.find;
    const act = el.dataset.act;
    if (act === 'route') {
      this.routeOpen = !this.routeOpen;
      el.setAttribute('aria-expanded', String(this.routeOpen));
      const panel = this.body.querySelector('.route-panel');
      if (this.routeOpen && !panel) el.closest('.d-actions').insertAdjacentHTML('afterend', this.#routePanelHtml());
      if (!this.routeOpen && panel) panel.remove();
      this.ctx.onRoutePanel?.(this.routeOpen);
    } else if (act === 'mode') {
      this.ctx.setMode(el.dataset.mode);
      this.body.querySelectorAll('[data-act="mode"]').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
    } else if (act === 'in-app-route') {
      this.ctx.onInAppRoute(f, this.ctx.getMode());
    } else if (act === 'comaps') {
      openAppUrl(coMapsUrl(f), () =>
        this.ctx.toast(`CoMaps åbnede ikke. Er den installeret? <a href="${APP_STORE.comaps}" target="_blank" rel="noopener">Hent CoMaps</a>`));
    } else if (act === 'osmand') {
      openAppUrl(osmandUrl(f), () =>
        this.ctx.toast(`OsmAnd åbnede ikke. <a href="${APP_STORE.osmand}" target="_blank" rel="noopener">Hent OsmAnd</a> eller <a href="${esc(osmandWebUrl(f, this.ctx.getMode()))}" target="_blank" rel="noopener">åbn ruten på osmand.net</a>`));
    } else if (act === 'copy') {
      const lat = this.details?.lat ?? f.lat;
      const lon = this.details?.lon ?? f.lon;
      const ok = await copyText(fmt.coords(lat, lon));
      this.ctx.toast(ok ? 'Koordinater kopieret' : 'Kunne ikke kopiere');
    } else if (act === 'share') {
      const url = findPageUrl(f.id);
      const title = `${f.displayName} (${f.redlist.da})`;
      if (navigator.share) {
        try { await navigator.share({ title, text: title, url }); } catch { /* cancelled */ }
      } else {
        const ok = await copyText(url);
        this.ctx.toast(ok ? 'Link kopieret' : 'Kunne ikke kopiere');
      }
    } else if (act === 'photo') {
      this.ctx.lightbox.open(this.#photos(), Number(el.dataset.index), f.displayName);
    } else if (act === 'save') {
      const saved = this.ctx.toggleSaved(f, this.details);
      el.outerHTML = this.#saveButtonHtml();
      this.ctx.toast(saved ? 'Gemt under Gemte' : 'Fjernet fra Gemte');
    } else if (act === 'fav') {
      const fav = this.ctx.toggleFavourite(f, this.details);
      this.refreshFavourite();
      this.ctx.toast(fav
        ? `${esc(f.displayName)} er nu en favoritart. Fund af den markeres med ♥.`
        : `${esc(f.displayName)} er ikke længere en favoritart.`);
    } else if (act === 'settings') {
      this.ctx.openSettings();
    } else if (act === 'retry') {
      this.show(f, { openRoute: this.routeOpen });
    }
  }
}

/** Full-screen, swipeable photo viewer. */
export class Lightbox {
  constructor(el) {
    this.el = el;
    this.track = el.querySelector('.lightbox-track');
    el.querySelector('.lightbox-close').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) this.close(); });
  }

  open(photos, index, name) {
    const { esc: e } = fmt;
    this.lastFocus = document.activeElement;
    this.track.innerHTML = photos.map((p, i) => {
      const credit = [p.rightsHolder && `© ${p.rightsHolder}`, p.license].filter(Boolean).join(' · ');
      return `<figure><img src="${e(p.url)}" alt="${e(name)} – billede ${i + 1} af ${photos.length}" decoding="async">
        <figcaption>${e(credit)}${photos.length > 1 ? ` · ${i + 1}/${photos.length}` : ''}</figcaption></figure>`;
    }).join('');
    this.el.hidden = false;
    requestAnimationFrame(() => {
      this.track.scrollLeft = index * this.track.clientWidth;
      this.el.querySelector('.lightbox-close').focus();
    });
  }

  close() {
    this.el.hidden = true;
    this.track.innerHTML = '';
    this.lastFocus?.focus?.();
  }
}
