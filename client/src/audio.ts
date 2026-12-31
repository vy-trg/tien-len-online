import { createSounds, type Sound } from "./sounds";

export interface Cue {
  sound: Sound;
  /** Seconds from now. */
  delay?: number;
  /** Counts the cards of a deal. */
  index?: number;
}

const VOLUME = 0.6;
const THRESHOLD_DB = -10;
/** A sound that waits longer than this for the browser to start the audio is too late. */
const LATE_MS = 1000;

/**
 * Browsers play nothing until the player taps, so the context is made by `unlock`. Without Web
 * Audio every call does nothing.
 */
export function createAudio(startOn: boolean) {
  let on = startOn;
  let ctx: AudioContext | undefined;
  /** Everything goes through it. Dropped when the sound is turned off, with all that still plays. */
  let compressor: DynamicsCompressorNode | undefined;
  let waiting: { since: number; start(): void }[] = [];

  function output(context: AudioContext): AudioNode {
    if (!compressor) {
      compressor = context.createDynamicsCompressor();
      compressor.threshold.value = THRESHOLD_DB;
      compressor.connect(context.destination);
    }
    return compressor;
  }

  function startWaiting() {
    if (ctx?.state !== "running") return;
    const now = Date.now();
    const ready = waiting.filter(({ since }) => now - since <= LATE_MS);
    waiting = [];
    for (const { start } of ready) start();
  }

  return {
    /** Call it from a tap or a key press. Also wakes the audio after iOS interrupted it. */
    unlock() {
      try {
        if (!ctx) {
          if (typeof AudioContext !== "function") return;
          ctx = new AudioContext();
          ctx.onstatechange = startWaiting;
        }
        if (ctx.state !== "running") ctx.resume().then(startWaiting, () => undefined);
      } catch {
        // No sound on this device.
      }
    },

    /** Returns a function that silences these sounds, also those still to come. */
    play(cues: readonly Cue[]): () => void {
      let stopped = false;
      let gain: GainNode | undefined;
      const start = () => {
        if (stopped || !on || !ctx) return;
        gain = ctx.createGain();
        gain.gain.value = VOLUME;
        gain.connect(output(ctx));
        const sound = createSounds(ctx, gain);
        for (const { sound: name, delay, index } of cues) sound(name, delay, index);
      };
      if (ctx?.state === "running") start();
      // The tap that unlocks the audio often causes the first sound, and resuming takes a moment.
      else if (ctx && on) waiting.push({ since: Date.now(), start });
      return () => {
        stopped = true;
        gain?.disconnect();
      };
    },

    setOn(next: boolean) {
      on = next;
      if (on) return;
      compressor?.disconnect();
      compressor = undefined;
      waiting = [];
    },

    close() {
      void ctx?.close().catch(() => undefined);
      ctx = undefined;
      compressor = undefined;
    },
  };
}
