// "New since last time". arter.dk record ids only grow (a higher id is a later
// report), so the app remembers the highest id seen on the previous visit.
// The baseline is fixed when a visit starts, so finds stay "new" while you
// look at them; it moves on when a visit of at least MIN_VISIT_MS ends, so a
// quick accidental open does not use them up.
import * as store from './storage.js';

const KEY = 'lastVisit';
const MIN_VISIT_MS = 20 * 1000;

export class LastVisit {
  constructor() {
    this.start();
  }

  /** Call when the app opens or comes back to the foreground. */
  start() {
    const v = store.load(KEY, null);
    const at = v ? new Date(v.at) : null;
    this.baseline = v && Number.isSafeInteger(v.maxId) && !Number.isNaN(at.getTime()) ? { maxId: v.maxId, at } : null;
    this.visitMax = this.baseline?.maxId ?? 0;
    this.startedAt = Date.now();
  }

  /** Note the finds loaded during this visit. */
  saw(finds) {
    for (const f of finds) if (f.id > this.visitMax) this.visitMax = f.id;
  }

  /** Reported after the previous visit? Nothing is new on the very first visit. */
  isNew(find) {
    return !!this.baseline && find.id > this.baseline.maxId;
  }

  /** Call when the app goes to the background or closes. */
  end() {
    if (Date.now() - this.startedAt < MIN_VISIT_MS || !this.visitMax) return;
    store.save(KEY, { maxId: this.visitMax, at: new Date().toISOString() });
  }
}
