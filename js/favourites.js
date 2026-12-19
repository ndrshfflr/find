// Favourite species, stored only on this device (localStorage). Finds are
// matched on the scientific name, because the live feed has no taxon id; a
// favourite species also matches its subspecies ("Genus species ssp").
import * as store from './storage.js';

const KEY = 'favourites';

export const speciesKey = (name) => (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const nameOf = (s) => s.vernacularName ?? s.scientificName;

export class Favourites {
  constructor(onChange) {
    this.onChange = onChange;
    const raw = store.load(KEY, []);
    this.species = Array.isArray(raw) ? raw.filter((s) => s && speciesKey(s.scientificName)) : [];
    this.#index();
  }

  get count() {
    return this.species.length;
  }

  /** Sorted by name, Danish name first where there is one. */
  list() {
    return [...this.species].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'da'));
  }

  has(scientificName) {
    return this.keys.has(speciesKey(scientificName));
  }

  /** Is this find of a favourite species (or a subspecies of one)? */
  matches(find) {
    const k = speciesKey(find?.scientificName);
    if (!k) return false;
    return this.keys.has(k) || this.keys.has(k.split(' ').slice(0, 2).join(' '));
  }

  /** species (or a find): { scientificName, vernacularName, groupName, taxonId }.
   * Returns true if it is a favourite afterwards. */
  toggle(species) {
    const k = speciesKey(species.scientificName);
    if (!k) return false;
    // A subspecies counts through its species, so un-marking it removes the species.
    const parent = k.split(' ').slice(0, 2).join(' ');
    const hit = this.keys.has(k) ? k : this.keys.has(parent) ? parent : null;
    if (hit) {
      this.species = this.species.filter((s) => speciesKey(s.scientificName) !== hit);
    } else {
      this.species.push({
        scientificName: species.scientificName.trim(),
        vernacularName: species.vernacularName ?? null,
        groupName: species.groupName ?? null,
        // arter.dk's taxon id, used by the 7-day search; looked up later if unknown.
        taxonId: species.taxonId ?? null,
        addedAt: new Date().toISOString(),
      });
    }
    this.#index();
    const ok = store.save(KEY, this.species);
    this.onChange?.(ok);
    return !hit;
  }

  /** Store a looked-up taxon id. No onChange: what is shown does not change. */
  setTaxonId(scientificName, taxonId) {
    const s = this.species.find((x) => speciesKey(x.scientificName) === speciesKey(scientificName));
    if (!s || taxonId == null) return;
    s.taxonId = taxonId;
    store.save(KEY, this.species);
  }

  #index() {
    this.keys = new Set(this.species.map((s) => speciesKey(s.scientificName)));
  }
}
