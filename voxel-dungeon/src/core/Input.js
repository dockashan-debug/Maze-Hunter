const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);

export class Input {
  keys = new Set();
  mouseX = 0;
  mouseY = 0;
  jumpRequested = false;

  constructor(canvas, actions) {
    this.canvas = canvas;
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented) return;
      if (event.code === 'Escape') {
        if (!event.repeat) actions.onEscape();
        return;
      }
      if (!this.locked) {
        if (!event.repeat && (event.code === 'KeyE' || event.code === 'KeyI')) actions.onInventoryClose?.();
        return;
      }
      if (movement.has(event.code)) {
        event.preventDefault();
        this.keys.add(event.code);
        return;
      }
      const number = /^Digit([1-9])$/.exec(event.code);
      const action = {
        Space: () => { this.jumpRequested = true; },
        KeyE: actions.onInteract,
        KeyI: actions.onInventory,
        KeyF: actions.onUse,
        KeyM: actions.onMap,
      }[event.code];
      if (!action && !number) return;
      event.preventDefault();
      if (event.repeat) return;
      if (number) actions.onSelect?.(Number(number[1]) - 1);
      else action();
    });
    document.addEventListener('keyup', event => this.keys.delete(event.code));
    document.addEventListener('mousemove', event => {
      if (!this.locked) return;
      this.mouseX += event.movementX || 0;
      this.mouseY += event.movementY || 0;
    });
    document.addEventListener('mousedown', event => {
      if (this.locked && event.button === 0) {
        event.preventDefault();
        actions.onAttack?.();
      }
    });
    document.addEventListener('wheel', event => {
      if (!this.locked || !event.deltaY) return;
      event.preventDefault();
      if (performance.now() < (this.nextScroll ?? 0)) return;
      this.nextScroll = performance.now() + 75;
      actions.onScroll?.(Math.sign(event.deltaY));
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) return;
      this.clear();
      actions.onUnlock();
    });
    window.addEventListener('blur', () => {
      this.clear();
      requestAnimationFrame(() => {
        if (!document.hasFocus()) actions.onUnlock();
      });
    });
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  lock() {
    if (this.locked) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timeout);
        document.removeEventListener('pointerlockchange', changed);
        document.removeEventListener('pointerlockerror', failed);
        if (error) reject(error);
        else resolve();
      };
      const changed = () => { if (this.locked) finish(); };
      const failed = () => finish(new Error('Mouse capture was denied'));
      const timeout = setTimeout(() => finish(new Error('Mouse capture timed out')), 1800);
      document.addEventListener('pointerlockchange', changed);
      document.addEventListener('pointerlockerror', failed);
      try {
        this.canvas.requestPointerLock()?.catch(finish);
      } catch (error) {
        finish(error);
      }
    });
  }

  clear() {
    this.keys.clear();
    this.mouseX = 0;
    this.mouseY = 0;
    this.jumpRequested = false;
    this.nextScroll = 0;
  }

  axis(negative, positive) {
    return Number(this.keys.has(positive)) - Number(this.keys.has(negative));
  }
}
