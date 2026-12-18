// Draggable bottom sheet with three snap states: closed, peek and full.

export class Sheet {
  constructor(el, { onStateChange } = {}) {
    this.el = el;
    this.grab = el.querySelector('.sheet-grab');
    this.handle = el.querySelector('.sheet-handle');
    this.body = el.querySelector('.sheet-body');
    this.onStateChange = onStateChange;
    this.state = 'closed';
    this.offset = null; // current translateY in px

    el.querySelector('.sheet-close').addEventListener('click', () => this.close());
    this.handle.addEventListener('click', () => {
      if (this.suppressClick) return;
      this.setState(this.state === 'full' ? 'peek' : 'full');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.state !== 'closed' && !document.querySelector('dialog[open]')) this.close();
    });
    window.addEventListener('resize', () => this.#apply(false));

    this.#bindGrabDrag();
    this.#bindBodyDrag();
  }

  get height() {
    return this.el.offsetHeight;
  }

  peekHeight() {
    return Math.round(Math.min(window.innerHeight * 0.5, 440));
  }

  /** Height of the sheet currently covering the screen, in px. */
  visibleHeight(state = this.state) {
    if (state === 'closed') return 0;
    if (state === 'peek') return this.peekHeight();
    return this.height;
  }

  open(state = 'peek') {
    this.setState(state);
  }

  close() {
    this.setState('closed');
  }

  setState(state) {
    const changed = state !== this.state;
    this.state = state;
    this.#apply(true);
    if (changed) this.onStateChange?.(state);
  }

  #targetOffset(state) {
    const h = this.height;
    if (state === 'closed') return h + 20;
    if (state === 'peek') return Math.max(0, h - this.peekHeight());
    return 0;
  }

  #apply(animate) {
    this.el.classList.toggle('dragging', !animate);
    this.offset = this.#targetOffset(this.state);
    this.el.style.transform = `translateY(${this.offset}px)`;
    this.el.setAttribute('aria-hidden', String(this.state === 'closed'));
    this.el.dataset.state = this.state;
    this.body.style.overflowY = this.state === 'full' ? 'auto' : 'hidden';
    this.handle.setAttribute('aria-label', this.state === 'full' ? 'Vis mindre' : 'Vis mere');
    if (this.state === 'closed') this.el.setAttribute('inert', '');
    else this.el.removeAttribute('inert');
  }

  #dragTo(offset) {
    this.offset = Math.max(0, Math.min(this.height, offset));
    this.el.style.transform = `translateY(${this.offset}px)`;
  }

  #release(velocity) {
    this.el.classList.remove('dragging');
    const h = this.height;
    const peekOffset = this.#targetOffset('peek');
    let next;
    if (velocity > 0.6) next = this.offset > peekOffset - 40 ? 'closed' : 'peek';
    else if (velocity < -0.6) next = 'full';
    else if (this.offset > peekOffset + (h - peekOffset) * 0.45) next = 'closed';
    else next = this.offset < peekOffset / 2 ? 'full' : 'peek';
    this.setState(next);
  }

  #bindGrabDrag() {
    let startY = 0;
    let startOffset = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let moved = false;
    let active = false;

    this.grab.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.sheet-close')) return;
      active = true;
      moved = false;
      startY = lastY = e.clientY;
      lastT = e.timeStamp;
      startOffset = this.offset ?? 0;
    });
    this.grab.addEventListener('pointermove', (e) => {
      if (!active) return;
      const dy = e.clientY - startY;
      if (!moved && Math.abs(dy) < 6) return;
      // Capture only once a drag starts, so a plain tap still clicks the handle.
      if (!moved) this.grab.setPointerCapture(e.pointerId);
      moved = true;
      this.el.classList.add('dragging');
      const dt = Math.max(1, e.timeStamp - lastT);
      velocity = (e.clientY - lastY) / dt;
      lastY = e.clientY;
      lastT = e.timeStamp;
      this.#dragTo(startOffset + dy);
    });
    const end = () => {
      if (!active) return;
      active = false;
      if (moved) {
        // A drag ends with a click on the handle; ignore that one.
        this.suppressClick = true;
        setTimeout(() => { this.suppressClick = false; }, 50);
        this.#release(velocity);
      }
    };
    this.grab.addEventListener('pointerup', end);
    this.grab.addEventListener('pointercancel', end);
  }

  // Dragging the content: in peek, an upward drag expands the sheet; in full,
  // a downward drag at the top of the scrolled content moves the sheet down.
  #bindBodyDrag() {
    let startY = 0;
    let startX = 0;
    let startOffset = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let mode = null; // null | 'sheet' | 'scroll'

    this.body.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      startY = lastY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      lastT = e.timeStamp;
      startOffset = this.offset ?? 0;
      mode = null;
    }, { passive: true });

    this.body.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      const dy = y - startY;
      const dx = e.touches[0].clientX - startX;
      if (mode == null) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (Math.abs(dx) > Math.abs(dy)) { mode = 'scroll'; return; } // e.g. swiping photos
        const atTop = this.body.scrollTop <= 0;
        mode = (this.state === 'peek') || (this.state === 'full' && atTop && dy > 0) ? 'sheet' : 'scroll';
        if (mode === 'sheet') this.el.classList.add('dragging');
      }
      if (mode !== 'sheet') return;
      e.preventDefault();
      const dt = Math.max(1, e.timeStamp - lastT);
      velocity = (y - lastY) / dt;
      lastY = y;
      lastT = e.timeStamp;
      this.#dragTo(startOffset + dy);
    }, { passive: false });

    const end = () => {
      if (mode === 'sheet') this.#release(velocity);
      mode = null;
    };
    this.body.addEventListener('touchend', end);
    this.body.addEventListener('touchcancel', end);
  }
}
