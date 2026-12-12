const sampleRate = 16000;
const beat = 60 / 76;
const chords = [
  [38, 45, 50, 53, 57],
  [34, 41, 46, 50, 53],
  [31, 43, 50, 55, 58],
  [33, 45, 52, 57, 60],
  [38, 45, 53, 57],
  [34, 46, 53, 57, 62],
  [31, 43, 50, 55, 58],
  [33, 45, 52, 57, 62],
];
const melody = [
  [1, 69], [2.5, 65], [5, 62], [7.25, 65],
  [9.25, 67], [10.75, 70], [13, 69], [15.25, 64],
  [17, 65], [19, 69], [20.75, 74], [23, 69],
  [25, 67], [27.5, 62], [29.25, 64],
];

export function dungeonMusic(context) {
  const length = Math.round(chords.length * 4 * beat * sampleRate);
  const buffer = context.createBuffer(1, length, sampleRate);
  const samples = buffer.getChannelData(0);

  const sound = (note, startBeat, duration, volume, plucked = false) => {
    const increment = 2 * Math.PI * 440 * 2 ** ((note - 69) / 12) / sampleRate;
    const start = Math.round(startBeat * beat * sampleRate);
    const end = Math.round(duration * sampleRate);
    const attack = (plucked ? 0.018 : 0.55) * sampleRate;
    const release = (plucked ? 0.23 : 0.65) * sampleRate;
    const echo = Math.round(0.24 * sampleRate);

    for (let i = 0; i < end; i++) {
      const phase = i * increment;
      const breath = Math.min(1, i / attack, (end - i) / release);
      const wave = Math.sin(phase);
      const tone = plucked ? (wave + Math.sin(phase * 2.005) * 0.21 + Math.sin(phase * 3.008) * 0.07) *
        Math.exp(-3.8 * i / sampleRate) : wave + Math.sin(phase * 2) * 0.11 + Math.sin(phase * 1.003) * 0.12;
      const value = tone * breath * volume;
      samples[(start + i) % length] += value;
      if (plucked) {
        samples[(start + i + echo) % length] += value * 0.24;
        samples[(start + i + 2 * echo) % length] += value * 0.1;
      }
    }
  };

  chords.forEach((chord, bar) => chord.forEach((note, voice) => {
    sound(note, bar * 4 + voice * 0.1, 4 * beat + 0.6, voice === 0 ? 0.1 : 0.047);
  }));
  for (const [start, note] of melody) sound(note, start, 1.65, 0.1, true);
  return buffer;
}
