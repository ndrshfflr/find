// Push test (hidden until push is built for real, see
// docs/push-notifications-plan.md). Tap the logo five times (or open
// ?pushtest=1) to show Settings › "Push-beskeder (test)". It subscribes this
// device with a test key and shows the subscription, so a notification can be
// sent to it by hand. On iPhone this works only in the app added to the home
// screen.
import * as store from './storage.js';

// Public half of the test key pair; the private half never leaves the sending
// computer. The real server will have its own pair.
const VAPID_PUBLIC_KEY = 'BAFBcNxTMQVi00rNKxWvo-JMFHZI4P_M565VTRDBU_sqtBnDEkYCy8kX12oOLU7aDa-xhr0wsJ8rqOZxNpngdbo';
const FLAG = 'pushTest';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const standalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

/** The service worker, or null if it is not running after a few seconds. */
const worker = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((resolve) => { setTimeout(() => resolve(null), 5000); }),
]);

function keyBytes(base64url) {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export class PushTest {
  /** els: { fieldset, status, sub, on, off, share, logo }, toast(html) */
  constructor(els, toast) {
    this.els = els;
    this.toast = toast;
    if (new URLSearchParams(window.location.search).has('pushtest')) store.save(FLAG, true);
    els.fieldset.hidden = !store.load(FLAG, false);

    // pointerup, not click: iOS turns quick taps into double-taps (zoom) and
    // drops the click for every second one.
    let taps = [];
    els.logo.addEventListener('pointerup', () => {
      const now = Date.now();
      taps = [...taps.filter((t) => now - t < 3000), now];
      if (taps.length < 5) return;
      taps = [];
      const on = !store.load(FLAG, false);
      store.save(FLAG, on);
      els.fieldset.hidden = !on;
      toast(on ? 'Push-test vises nu under Indstillinger.' : 'Push-test skjult.');
    });
    els.on.addEventListener('click', () => this.#subscribe());
    els.off.addEventListener('click', () => this.#unsubscribe());
    els.share.addEventListener('click', () => this.#share());
  }

  /** Update the status line; call when Settings opens. */
  async render() {
    if (this.els.fieldset.hidden) return;
    const { status, sub, on, off, share } = this.els;
    let text;
    let json = '';
    if (!supported()) {
      text = standalone()
        ? 'Push understøttes ikke her (kræver iOS 16.4 eller nyere).'
        : 'Push virker kun i appen på hjemmeskærmen: åbn Skolli derfra.';
    } else {
      status.textContent = 'Tjekker…';
      const reg = await worker();
      if (!reg) {
        status.textContent = 'Appens service worker kører ikke. Luk Skolli helt, og åbn den igen.';
        on.hidden = off.hidden = share.hidden = sub.hidden = true;
        return;
      }
      const subscription = await reg.pushManager.getSubscription();
      json = subscription ? JSON.stringify(subscription) : '';
      text = subscription
        ? 'Slået til. Send adressen herunder til Claude, så kommer der en testbesked.'
        : Notification.permission === 'denied'
          ? 'Beskeder er slået fra for Skolli i iOS: Indstillinger › Notifikationer › Skolli.'
          : 'Slået fra.';
    }
    status.textContent = text;
    sub.value = json;
    sub.hidden = !json;
    on.hidden = !supported() || !!json;
    off.hidden = !json;
    share.hidden = !json;
  }

  async #subscribe() {
    try {
      // Ask straight from the tap: iOS only allows the prompt from a user action.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        this.toast('Beskeder blev ikke tilladt.');
        return this.render();
      }
      const reg = await worker();
      if (!reg) throw new Error('appens service worker kører ikke');
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
    } catch (err) {
      this.toast(`Kunne ikke slå push til: ${err.message}`);
    }
    return this.render();
  }

  async #unsubscribe() {
    const reg = await worker();
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
    return this.render();
  }

  async #share() {
    const text = this.els.sub.value;
    if (navigator.share) {
      try { await navigator.share({ title: 'Skolli push-adresse', text }); } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.toast('Kopieret');
    } catch {
      this.els.sub.select();
    }
  }
}
