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
  hurt: [[98, 0.26, 'sawtooth', 0.12], [180, 0.21, 'noise', 0.2]],
};

export class DungeonAudio {
  unlock() {
    if (!window.AudioContext) return;
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.volume ?? 0.65;
      this.master.connect(this.context.destination);
      this.noise = this.context.createBuffer(1, this.context.sampleRate * 2, this.context.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

      const source = this.context.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = this.context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 450;
      this.ambience = this.context.createGain();
      this.ambience.gain.value = 0;
      source.connect(filter).connect(this.ambience).connect(this.master);
      source.start();
    }

    this.context.resume().catch(() => {});
  }

  setVolume(volume) {
    this.volume = volume;
    if (this.master) this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.04);
  }

  torch(distance, time) {
    if (!this.ambience) return;
    const gain = Math.max(0, 1 - distance / 6) * (0.065 + 0.021 * Math.sin(time * 21));
    this.ambience.gain.setTargetAtTime(gain, this.context.currentTime, 0.08);
  }

  effect(name) {
    if (!this.context) return;
    for (const [frequency, duration, type, volume, delay = 0] of effects[name]) {
      const start = this.context.currentTime + delay;
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.001, start);
      envelope.gain.exponentialRampToValueAtTime(volume, start + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
      envelope.connect(this.master);
      let source;
      if (type === 'noise') {
        source = this.context.createBufferSource();
        source.buffer = this.noise;
        const filter = this.context.createBiquadFilter();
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
      source.start(start);
      source.stop(start + duration);
    }
  }
}
