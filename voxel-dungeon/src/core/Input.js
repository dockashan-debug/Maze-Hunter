export class Input {
  keys = new Set();
  mouseX = 0;
  mouseY = 0;
  jumpRequested = false;

  constructor(canvas, { onEscape, onUnlock, onInteract }) {
    this.canvas = canvas;
    const keys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE']);
    document.addEventListener('keydown', event => {
      if (event.code === 'Escape') {
        onEscape();
        return;
      }
      if (!this.locked || !keys.has(event.code)) return;
      event.preventDefault();
      if (event.code === 'Space' && !event.repeat) this.jumpRequested = true;
      this.keys.add(event.code);
      if (event.code === 'KeyE' && !event.repeat) onInteract();
    });
    document.addEventListener('keyup', event => this.keys.delete(event.code));
    document.addEventListener('mousemove', event => {
      if (!this.locked) return;
      this.mouseX += event.movementX;
      this.mouseY += event.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) {
        this.clear();
        onUnlock();
      }
    });
    window.addEventListener('blur', () => {
      this.clear();
      onUnlock();
    });
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  async lock() {
    await this.canvas.requestPointerLock();
    if (this.locked) return;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error('Mouse capture timed out')), 1000);
      const changed = () => this.locked && finish();
      const failed = () => finish(new Error('Mouse capture was denied'));
      const finish = error => {
        clearTimeout(timeout);
        document.removeEventListener('pointerlockchange', changed);
        document.removeEventListener('pointerlockerror', failed);
        if (error) reject(error);
        else resolve();
      };
      document.addEventListener('pointerlockchange', changed);
      document.addEventListener('pointerlockerror', failed);
    });
  }

  clear() {
    this.keys.clear();
    this.mouseX = 0;
    this.mouseY = 0;
    this.jumpRequested = false;
  }

  axis(negative, positive) {
    return Number(this.keys.has(positive)) - Number(this.keys.has(negative));
  }
}
