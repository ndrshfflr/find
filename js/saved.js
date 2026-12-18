// Saved finds, stored only on this device (localStorage). Each entry keeps
// the find and, when loaded, its details, so it stays readable after the
// find has dropped out of the live feed and while offline.
import { redlistByKey } from './arterApi.js';
import * as store from './storage.js';

const KEY = 'saved';

const toDate = (s) => (s ? new Date(s) : null);

function serialize(find, details) {
  return { find: { ...find, redlist: find.redlist.key }, details: details ?? null, savedAt: new Date().toISOString() };
}

function revive(entry) {
  const f = entry.find;
  const d = entry.details;
  return {
    find: { ...f, redlist: redlistByKey(f.redlist), observedAt: toDate(f.observedAt), recordedAt: toDate(f.recordedAt) },
    details: d ? { ...d, observedAt: toDate(d.observedAt), recordedAt: toDate(d.recordedAt) } : null,
    savedAt: toDate(entry.savedAt),
  };
}

export class SavedFinds {
  constructor(onChange) {
    this.onChange = onChange;
    const raw = store.load(KEY, []);
    this.entries = Array.isArray(raw) ? raw.flatMap((e) => { try { return [revive(e)]; } catch { return []; } }) : [];
  }

  get count() {
    return this.entries.length;
  }

  has(id) {
    return this.entries.some((e) => e.find.id === id);
  }

  /** Newest saved first. */
  finds() {
    return [...this.entries].sort((a, b) => b.savedAt - a.savedAt).map((e) => e.find);
  }

  details(id) {
    return this.entries.find((e) => e.find.id === id)?.details ?? null;
  }

  /** Returns true if the find is saved afterwards. */
  toggle(find, details) {
    if (this.has(find.id)) {
      this.entries = this.entries.filter((e) => e.find.id !== find.id);
    } else {
      this.entries.push(revive(serialize(find, details)));
    }
    this.#persist();
    return this.has(find.id);
  }

  /** Keep the stored details current once they have been loaded. */
  updateDetails(id, details) {
    const e = this.entries.find((x) => x.find.id === id);
    if (!e || !details) return;
    e.details = details;
    this.#persist(false);
  }

  #persist(notify = true) {
    const ok = store.save(KEY, this.entries.map((e) => ({
      find: { ...e.find, redlist: e.find.redlist.key },
      details: e.details,
      savedAt: e.savedAt.toISOString(),
    })));
    if (notify) this.onChange?.(ok);
  }
}
