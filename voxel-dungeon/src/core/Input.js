import { RuntimeFailure } from './RuntimeFailure.js';

const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);

export class Input {
  keys = new Set();
  mouseX = 0;
  mouseY = 0;
  jumpRequested = false;
  captureRequested = false;

  constructor(canvas, actions, signal) {
    this.canvas = canvas;
    const options = { signal };
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented) return;
      if (event.code === 'Escape') {
        if (!event.repeat) actions.onEscape();
        return;
      }
      if (event.code === 'KeyI' || event.code === 'KeyM') {
        event.preventDefault();
        if (!event.repeat) (event.code === 'KeyI' ? actions.onInventory : actions.onMap)?.();
        return;
      }
      if (!this.locked || !this.captureRequested) return;
      if (movement.has(event.code)) {
        event.preventDefault();
        if (!event.repeat) this.keys.add(event.code);
        return;
      }
      const number = /^Digit([1-9])$/.exec(event.code);
      const action = {
        Space: () => { this.jumpRequested = true; },
        KeyE: actions.onInteract,
        KeyF: actions.onUse,
      }[event.code];
      if (!action && !number) return;
      event.preventDefault();
      if (event.repeat) return;
      if (number) actions.onSelect?.(Number(number[1]) - 1);
      else action();
    }, options);
    document.addEventListener('keyup', event => this.keys.delete(event.code), options);
    document.addEventListener('mousemove', event => {
      if (!this.locked || !this.captureRequested) return;
      this.mouseX += event.movementX || 0;
      this.mouseY += event.movementY || 0;
    }, options);
    document.addEventListener('mousedown', event => {
      if (this.locked && this.captureRequested && event.button === 0) {
        event.preventDefault();
        actions.onAttack?.();
      }
    }, options);
    document.addEventListener('wheel', event => {
      if (!this.locked || !this.captureRequested || !event.deltaY) return;
      event.preventDefault();
      if (performance.now() < (this.nextScroll ?? 0)) return;
      this.nextScroll = performance.now() + 75;
      actions.onScroll?.(Math.sign(event.deltaY));
    }, { passive: false, signal });
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) {
        if (this.captureRequested) this.pendingLock?.finish();
        else document.exitPointerLock();
        return;
      }
      this.release();
      actions.onUnlock();
    }, options);
    document.addEventListener('pointerlockerror', event => {
      this.pendingLock?.finish(new RuntimeFailure('pointer-lock', event));
    }, options);
    const interrupt = () => {
      this.release();
      actions.onUnlock();
    };
    window.addEventListener('blur', interrupt, options);
    window.addEventListener('focus', () => this.clear(), options);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) interrupt();
    }, options);
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  get active() {
    return this.captureRequested && this.locked;
  }

  lock() {
    if (this.pendingLock) return this.pendingLock.promise;
    if (this.locked) {
      return this.captureRequested ? Promise.resolve() : Promise.reject(new RuntimeFailure('pointer-interrupted'));
    }

    this.captureRequested = true;
    let resolveLock, rejectLock;
    const promise = new Promise((resolve, reject) => {
      resolveLock = resolve;
      rejectLock = reject;
    });
    const finish = error => {
      if (this.pendingLock?.promise !== promise) return;
      clearTimeout(timeout);
      this.pendingLock = null;
      if (error) {
        this.captureRequested = false;
        rejectLock(error);
      } else resolveLock();
    };
    const failed = error => finish(new RuntimeFailure('pointer-lock', error));
    const timeout = setTimeout(() => failed(new Error('Pointer lock timed out')), 1800);
    this.pendingLock = { promise, finish };
    try {
      this.canvas.requestPointerLock()?.catch(failed);
    } catch (error) {
      failed(error);
    }
    return promise;
  }

  release() {
    const shouldExit = this.captureRequested && this.locked;
    this.captureRequested = false;
    this.pendingLock?.finish(new RuntimeFailure('pointer-interrupted'));
    this.clear();
    if (shouldExit) document.exitPointerLock();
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
