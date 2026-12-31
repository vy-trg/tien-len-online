export type Sound = "deal" | "play" | "turn" | "clear" | "chop" | "win" | "tick";

/** Every sound is made here with Web Audio; there are no audio files. */
export function createSounds(ctx: BaseAudioContext, out: AudioNode) {
  function fading(volume: number, at: number, length: number): GainNode {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(out);
    return gain;
  }

  function tone(at: number, from: number, length: number, volume: number, to = from) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    osc.connect(fading(volume, at, length));
    osc.start(at);
    osc.stop(at + length);
  }

  function hiss(length: number, shape: (part: number) => number): AudioBufferSourceNode {
    const samples = Math.ceil(ctx.sampleRate * length);
    const buffer = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = (Math.random() * 2 - 1) * shape(i / samples);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    return source;
  }

  function noise(
    at: number,
    length: number,
    volume: number,
    frequency: number,
    q: number,
    type: BiquadFilterType = "bandpass",
  ) {
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const source = hiss(length, () => 1);
    source.connect(filter).connect(fading(volume, at, length));
    source.start(at);
  }

  function paper(at: number, volume: number, frequency: number, length: number) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(frequency * 2.2, at);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.6, at + length);
    const gain = ctx.createGain();
    gain.gain.value = volume;
    const source = hiss(length, (part) => Math.sin(Math.PI * part) ** 2);
    source.connect(filter).connect(gain).connect(out);
    source.start(at);
  }

  function wood(at: number, frequency: number, volume: number, length: number) {
    tone(at, frequency, length, volume);
    tone(at, frequency * 3.93, length * 0.25, volume * 0.22);
    noise(at, 0.012, volume * 0.8, frequency * 3, 1);
  }

  /** `index` counts the cards of a deal. */
  const sounds: Record<Sound, (at: number, index: number) => void> = {
    deal: (at, index) => paper(at, 0.55, 1000 + (index % 3) * 150, 0.1),
    play(at) {
      paper(at, 1, 1100, 0.09);
      tone(at + 0.04, 210, 0.07, 0.22, 130);
    },
    turn(at) {
      tone(at, 420, 0.11, 0.4, 420 * 1.8);
      tone(at + 0.13, 560, 0.11, 0.4, 560 * 1.8);
      tone(at + 0.26, 840, 0.17, 0.42, 840 * 1.6);
    },
    clear: (at) => paper(at, 0.9, 700, 0.42),
    chop(at) {
      tone(at, 150, 0.45, 1.2, 42);
      noise(at, 0.2, 1, 700, 0.5, "lowpass");
      noise(at, 0.05, 0.7, 2600, 0.8);
      [196, 291, 409, 547].forEach((f, i) => tone(at + 0.01, f, 1.5 - i * 0.25, 0.22 / (i + 1)));
    },
    win(at) {
      const melody = [
        [0, 523.3],
        [0.12, 523.3],
        [0.24, 659.3],
        [0.36, 784],
        [0.54, 659.3],
        [0.66, 784],
      ] as const;
      for (const [after, f] of melody) wood(at + after, f, 0.45, 0.25);
      wood(at + 0.84, 1046.5, 0.45, 0.8);
      const bass = [
        [0, 130.8],
        [0.36, 196],
        [0.84, 261.6],
      ] as const;
      for (const [after, f] of bass) tone(at + after, f, 0.25, 0.35);
      tone(at + 1.02, 900, 0.09, 0.25, 900 * 1.9);
      tone(at + 1.1, 1200, 0.09, 0.25, 1200 * 1.9);
    },
    tick(at) {
      tone(at, 190, 0.16, 0.9, 110);
      tone(at + 0.17, 165, 0.18, 0.65, 100);
      wood(at, 300, 0.12, 0.06);
    },
  };
  return (sound: Sound, delay = 0, index = 0) =>
    sounds[sound](ctx.currentTime + 0.01 + delay, index);
}
