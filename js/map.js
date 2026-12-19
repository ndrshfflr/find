// Leaflet map: find markers (clustered), my position, selection and route.
/* global L */
import { REDLIST_UNKNOWN } from './arterApi.js';

const DENMARK = L.latLngBounds([54.55, 8.0], [57.8, 15.25]);

const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bidragydere';
const ORTHO_ATTRIBUTION = 'Luftfoto © <a href="https://www.klimadatastyrelsen.dk/">Klimadatastyrelsen</a>';

// Spring orthophoto in Web Mercator from Datafordeleren (Klimadatastyrelsen).
// Needs the user's own free API key, entered in Settings.
const orthoUrl = (key) =>
  'https://wmts.datafordeler.dk/GeoDanmarkOrto/orto_foraar_webm/1.0.0/WMTS?service=WMTS&request=GetTile' +
  '&version=1.0.0&layer=orto_foraar_webm&style=default&format=image/jpeg&tilematrixset=DFD_GoogleMapsCompatible' +
  `&tilematrix={z}&tilerow={y}&tilecol={x}&apikey=${encodeURIComponent(key)}`;

// A small heart on the marker's corner marks a favourite species.
const FAV_PIN = '<svg class="fav-pin" aria-hidden="true"><use href="#i-heart"/></svg>';

/** isNew: a pulsing alert; unseen: reported since the previous visit (a dot). */
function markerIcon(find, { selected, isNew, isFav, unseen }) {
  const r = find.redlist;
  const big = r.redListed;
  const size = big ? 28 : isFav ? 22 : 18;
  const cls = `find-marker${big ? ' big' : ''}${selected ? ' selected' : ''}${isNew ? ' new' : ''}${isFav ? ' fav' : ''}${unseen ? ' unseen' : ''}`;
  return L.divIcon({
    className: '',
    html: `<div class="${cls}" style="--c:${r.color};--ink:${r.ink};width:${size}px;height:${size}px">${big ? r.code : ''}${isFav ? FAV_PIN : ''}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function clusterIcon(cluster, isNew, isFav) {
  let top = REDLIST_UNKNOWN;
  let hasNew = false;
  let hasFav = false;
  for (const m of cluster.getAllChildMarkers()) {
    if (m.options.find.redlist.rank < top.rank) top = m.options.find.redlist;
    hasNew = hasNew || isNew(m.options.find.id);
    hasFav = hasFav || isFav(m.options.find);
  }
  const n = cluster.getChildCount();
  const size = n < 10 ? 36 : n < 50 ? 42 : 50;
  const label = `${n} fund, mest truede: ${top.da}${hasFav ? ', med favoritart' : ''}`;
  return L.divIcon({
    className: '',
    html: `<div class="find-cluster${hasNew ? ' new' : ''}${hasFav ? ' fav' : ''}" style="--c:${top.color};--ink:${top.ink};width:${size}px;height:${size}px" aria-label="${label}">${n}${hasFav ? FAV_PIN : ''}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export class FindMap {
  constructor(el, {
    view, layer, orthoKey, onSelect, onViewChange, onLayerChange,
    isNew = () => false, isFav = () => false, isUnseen = () => false,
  }) {
    this.onSelect = onSelect;
    this.isNew = isNew;
    this.isFav = isFav;
    this.isUnseen = isUnseen;
    this.onViewChange = onViewChange;
    this.onLayerChange = onLayerChange;
    this.markers = new Map(); // find id -> marker
    this.selectedId = null;
    this.userInteracted = false;

    this.map = L.map(el, { zoomControl: false, attributionControl: true, worldCopyJump: false, tap: false });
    this.map.attributionControl.setPrefix('Data: <a href="https://arter.dk" target="_blank" rel="noopener">arter.dk</a> | <a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    L.control.zoom({ position: 'topleft', zoomInTitle: 'Zoom ind', zoomOutTitle: 'Zoom ud' }).addTo(this.map);

    if (view && Number.isFinite(view.lat) && Number.isFinite(view.lon) && Number.isFinite(view.zoom)) {
      this.map.setView([view.lat, view.lon], view.zoom);
    } else {
      this.map.fitBounds(DENMARK);
    }

    this.baseLayers = {
      osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: OSM_ATTRIBUTION, className: 'osm-tiles',
      }),
    };
    this.layerControl = null;
    this.setOrthoKey(orthoKey, layer);

    this.cluster = L.markerClusterGroup({
      iconCreateFunction: (c) => clusterIcon(c, this.isNew, this.isFav),
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 50,
      chunkedLoading: true,
    });
    this.map.addLayer(this.cluster);

    this.selectionLayer = L.layerGroup().addTo(this.map);
    this.meLayer = L.layerGroup().addTo(this.map);
    this.routeLayer = L.layerGroup().addTo(this.map);

    el.addEventListener('pointerdown', () => { this.userInteracted = true; }, { passive: true });
    this.map.on('moveend', () => {
      const c = this.map.getCenter();
      this.onViewChange?.({ lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5), zoom: this.map.getZoom() });
    });
    this.map.on('baselayerchange', (e) => {
      const key = Object.entries(this.baseLayers).find(([, l]) => l === e.layer)?.[0];
      if (key) {
        this.currentLayer = key;
        this.onLayerChange?.(key);
      }
    });
  }

  /** (Re)build the layer switcher; the aerial layer only exists with a key. */
  setOrthoKey(key, preferred) {
    const current = preferred ?? this.currentLayer ?? 'osm';
    if (this.baseLayers.ortho) {
      this.map.removeLayer(this.baseLayers.ortho);
      delete this.baseLayers.ortho;
    }
    if (key) {
      this.baseLayers.ortho = L.tileLayer(orthoUrl(key), { maxZoom: 20, maxNativeZoom: 19, attribution: ORTHO_ATTRIBUTION });
    }
    this.currentLayer = this.baseLayers[current] ? current : 'osm';
    const active = this.baseLayers[this.currentLayer];
    Object.values(this.baseLayers).forEach((l) => { if (l !== active) this.map.removeLayer(l); });
    active.addTo(this.map);

    this.layerControl?.remove();
    this.layerControl = null;
    if (this.baseLayers.ortho) {
      this.layerControl = L.control.layers(
        { Kort: this.baseLayers.osm, Luftfoto: this.baseLayers.ortho },
        null,
        { position: 'topright', collapsed: true },
      ).addTo(this.map);
      const toggle = this.layerControl.getContainer().querySelector('.leaflet-control-layers-toggle');
      toggle?.setAttribute('aria-label', 'Vælg kortlag');
      toggle?.setAttribute('title', 'Vælg kortlag');
    }
  }

  setFinds(finds) {
    this.cluster.clearLayers();
    this.markers.clear();
    const list = finds.map((f) => {
      const fav = this.isFav(f);
      const m = L.marker([f.lat, f.lon], {
        icon: this.#icon(f, f.id === this.selectedId),
        find: f,
        keyboard: true,
        title: `${f.displayName} (${f.redlist.da}${fav ? ', favoritart' : ''})`,
        alt: f.displayName,
        // Favourite species on top, then red-listed finds, most threatened highest.
        zIndexOffset: (fav ? 20000 : 0) + (f.redlist.redListed ? (20 - f.redlist.rank) * 1000 : 0),
        riseOnHover: true,
      });
      m.on('click', () => this.onSelect?.(f, 'map'));
      this.markers.set(f.id, m);
      return m;
    });
    this.cluster.addLayers(list);
    if (this.selectedId != null && !this.markers.has(this.selectedId)) this.selectionLayer.clearLayers();
  }

  #icon(find, selected) {
    return markerIcon(find, {
      selected, isNew: this.isNew(find.id), isFav: this.isFav(find), unseen: this.isUnseen(find),
    });
  }

  /** Highlight a find, draw its uncertainty circles and bring it into view. */
  select(find, { details, bottomInset = 0, zoomTo = false } = {}) {
    const prev = this.markers.get(this.selectedId);
    if (prev) prev.setIcon(this.#icon(prev.options.find, false));
    this.selectedId = find?.id ?? null;
    this.selectionLayer.clearLayers();
    if (!find) return;

    const m = this.markers.get(find.id);
    if (m) m.setIcon(this.#icon(find, true));
    this.drawUncertainty(find, details);

    const latlng = L.latLng(find.lat, find.lon);
    const reveal = () => this.panIntoView(latlng, bottomInset);
    if (zoomTo && m) {
      this.cluster.zoomToShowLayer(m, reveal);
    } else if (zoomTo) {
      this.map.setView(latlng, Math.max(this.map.getZoom(), 14));
      reveal();
    } else {
      reveal();
    }
  }

  drawUncertainty(find, details) {
    this.selectionLayer.clearLayers();
    const latlng = [find.lat, find.lon];
    const unc = details?.uncertainty ?? find.uncertainty;
    if (unc && unc > 0) {
      L.circle(latlng, { radius: unc, className: 'unc-circle', color: find.redlist.color, weight: 2, fillOpacity: 0.12, interactive: false })
        .addTo(this.selectionLayer);
    }
    if (details?.blurRadius) {
      L.circle(latlng, { radius: details.blurRadius, color: '#666', weight: 2, dashArray: '6 6', fillOpacity: 0.05, interactive: false })
        .addTo(this.selectionLayer);
    }
  }

  /** Pan so the point sits in the visible area above the bottom sheet. */
  panIntoView(latlng, bottomInset) {
    const size = this.map.getSize();
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 0;
    const p = this.map.latLngToContainerPoint(latlng);
    const visibleBottom = size.y - bottomInset;
    const margin = 40;
    if (p.y > top + margin && p.y < visibleBottom - margin && p.x > margin && p.x < size.x - margin) return;
    const targetY = top + (visibleBottom - top) / 2;
    this.map.panBy([p.x - size.x / 2, p.y - targetY], { animate: true });
  }

  setMyPosition(pos) {
    this.meLayer.clearLayers();
    if (!pos) return;
    const ll = [pos.lat, pos.lon];
    if (pos.accuracy) {
      L.circle(ll, { radius: pos.accuracy, className: 'acc-circle', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(this.meLayer);
    }
    L.marker(ll, {
      icon: L.divIcon({ className: '', html: '<div class="my-pos"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 50000,
    }).addTo(this.meLayer);
  }

  centerOn(pos, zoom) {
    this.map.setView([pos.lat, pos.lon], zoom ?? Math.max(this.map.getZoom(), 12));
  }

  showRoute(geojson, from, to, bottomInset = 0) {
    this.routeLayer.clearLayers();
    const line = L.geoJSON(geojson, { style: { className: 'route-line', weight: 6, opacity: 0.9 }, interactive: false });
    line.addTo(this.routeLayer);
    const bounds = line.getBounds().extend([from.lat, from.lon]).extend([to.lat, to.lon]);
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 0;
    this.map.fitBounds(bounds, { paddingTopLeft: [30, top + 90], paddingBottomRight: [30, bottomInset + 40] });
  }

  clearRoute() {
    this.routeLayer.clearLayers();
  }

  invalidate() {
    this.map.invalidateSize();
  }
}
