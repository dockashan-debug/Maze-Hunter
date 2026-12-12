export class FrameLoop {
  constructor(tick) {
    this.tick = tick;
  }

  request() {
    if (!this.disposed && this.pending === undefined) this.pending = requestAnimationFrame(this.frame);
  }

  frame = timestamp => {
    this.pending = undefined;
    if (!this.disposed && this.tick(timestamp)) this.request();
  };

  dispose() {
    this.disposed = true;
    if (this.pending !== undefined) cancelAnimationFrame(this.pending);
    this.pending = undefined;
  }
}
