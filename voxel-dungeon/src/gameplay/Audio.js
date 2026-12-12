import { RuntimeFailure } from '../core/RuntimeFailure.js';

const effects = {
  plate: [[98, 0.15, 'triangle', 0.14], [220, 0.16, 'noise', 0.08]],
  warning: [[410, 0.15, 'triangle', 0.09], [320, 0.16, 'triangle', 0.1, 0.16]],
  fall: [[74, 0.28, 'noise', 0.2], [58, 0.28, 'triangle', 0.13]],
  punch: [[120, 0.11, 'noise', 0.13]],
  stab: [[560, 0.12, 'noise', 0.08]],
  slash: [[360, 0.18, 'noise', 0.11]],
  cleave: [[230, 0.25, 'noise', 0.15]],
  strike: [[105, 0.13, 'triangle', 0.16], [370, 0.16, 'noise', 0.12]],
  select: [[440, 0.065, 'sine', 0.09]],
  pickup: [[520, 0.09, 'sine', 0.13], [780, 0.12, 'sine', 0.1, 0.05]],
  step: [[64, 0.09, 'noise', 0.13]],
  door: [[105, 0.28, 'triangle', 0.14], [52, 0.4, 'noise', 0.15]],
  coin: [[740, 0.11, 'sine', 0.2], [1110, 0.2, 'sine', 0.17, 0.06]],
  chest: [[130, 0.27, 'triangle', 0.15], [520, 0.22, 'sine', 0.14, 0.12], [780, 0.35, 'sine', 0.14, 0.2]],
  portal: [[262, 0.28, 'triangle', 0.08], [392, 0.35, 'sine', 0.08, 0.07], [523, 0.4, 'sine', 0.06, 0.13]],
  hurt: [[98, 0.26, 'sawtooth', 0.12], [180, 0.21, 'noise', 0.2]],
};
const hazardCues = new Set(['plate', 'warning', 'fall']);
const ambienceInterval = 1 / 30;
export const warningCueDuration = Math.max(...effects.warning.map(([, duration, , , delay = 0]) => duration + delay));

export class DungeonAudio {
  hazardSources = new Set();
  ambienceGain = 0;

  constructor(onFailure) {
    this.onFailure = onFailure;
  }

  unlock() {
    if (this.disposed || this.initializationFailed || this.resuming) return;
    if (!this.context) {
      let context;
      try {
        context = new window.AudioContext();
        const master = context.createGain();
        master.gain.value = this.volume ?? 0.65;
        master.connect(context.destination);
        const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

        const source = context.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 450;
        const ambience = context.createGain();
        ambience.gain.value = 0;
        source.connect(filter).connect(ambience).connect(master);
        source.start();
        Object.assign(this, { context, master, noise, ambience, ambientSource: source });
      } catch (error) {
        this.initializationFailed = true;
        if (context) Promise.resolve().then(() => context.close()).catch(() => {});
        this.onFailure(new RuntimeFailure('audio-init', error));
        return;
      }
    }

    if (this.context.state === 'running') {
      if (this.resumeFailed) this.onFailure(null);
      this.resumeFailed = false;
      return;
    }
    this.resuming = true;
    return this.resume();
  }

  async resume() {
    try {
      await this.context.resume();
      if (!this.disposed && this.resumeFailed) this.onFailure(null);
      this.resumeFailed = false;
    } catch (error) {
      if (!this.disposed && !this.resumeFailed) this.onFailure(new RuntimeFailure('audio-resume', error));
      this.resumeFailed = true;
    } finally {
      this.resuming = null;
    }
  }

  setVolume(volume) {
    if (this.volume === volume) return;
    this.volume = volume;
    if (this.master) this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.04);
  }

  get ready() {
    return this.context?.state === 'running';
  }

  torch(distance, time) {
    if (!this.context || this.context.state === 'closed' || (!this.ready && distance < 6)) return;
    const gain = distance < 6 ? (1 - distance / 6) * (0.065 + 0.021 * Math.sin(time * 21)) : 0;
    if (gain === this.ambienceGain) return;
    // Update the quiet torch flutter at 30 Hz; fades to or from silence happen immediately.
    if (gain && this.ambienceGain && time - this.ambienceTime < ambienceInterval - 1e-9) return;
    this.ambience.gain.setTargetAtTime(gain, this.context.currentTime, 0.08);
    this.ambienceGain = gain;
    this.ambienceTime = time;
  }

  effect(name) {
    if (this.context?.state !== 'running') return false;
    for (const [frequency, duration, type, volume, delay = 0] of effects[name]) {
      const start = this.context.currentTime + delay;
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.001, start);
      envelope.gain.exponentialRampToValueAtTime(volume, start + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
      envelope.connect(this.master);
      let source, filter;
      if (type === 'noise') {
        source = this.context.createBufferSource();
        source.buffer = this.noise;
        filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = frequency * 7;
        source.connect(filter).connect(envelope);
      } else {
        source = this.context.createOscillator();
        source.type = type;
        source.frequency.setValueAtTime(frequency, start);
        source.frequency.exponentialRampToValueAtTime(frequency * 0.68, start + duration);
        source.connect(envelope);
      }
      if (hazardCues.has(name)) this.hazardSources.add(source);
      source.onended = () => {
        this.hazardSources.delete(source);
        source.disconnect();
        filter?.disconnect();
        envelope.disconnect();
      };
      source.start(start);
      source.stop(start + duration);
    }
    return true;
  }

  stopHazardCues() {
    for (const source of this.hazardSources) source.stop();
    this.hazardSources.clear();
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const { context, ambientSource, master } = this;
    this.context = this.ambientSource = this.master = this.ambience = this.noise = null;
    this.stopHazardCues();
    if (!context || context.state === 'closed') return;
    ambientSource?.stop();
    ambientSource?.disconnect();
    master?.disconnect();
    try {
      await context.close();
    } catch (error) {
      // Closing can race with the browser tearing down the page.
      if (context.state !== 'closed') console.warn(error);
    }
  }
}
