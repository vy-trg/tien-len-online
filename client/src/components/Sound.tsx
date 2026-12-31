import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createAudio, type Cue } from "../audio";
import { readStorage, writeStorage } from "../storage";

const KEY = "tienlen.sound";

interface SoundValue {
  on: boolean;
  toggle(): void;
  play(cues: readonly Cue[]): () => void;
}

const SoundContext = createContext<SoundValue>({
  on: true,
  toggle: () => undefined,
  play: () => () => undefined,
});

export const useSound = () => useContext(SoundContext);

/** Safari on iPhone does not count pointerdown or touchstart as a tap that may start audio. */
const TAPS = ["touchend", "click", "keydown"] as const;

export function SoundProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(() => readStorage(KEY) !== "off");
  const [audio] = useState(() => createAudio(on));

  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === "visible") audio.unlock();
    };
    // Capture: before the app reacts to the same tap, which may already play a sound.
    for (const tap of TAPS) document.addEventListener(tap, wake, true);
    return () => {
      for (const tap of TAPS) document.removeEventListener(tap, wake, true);
      audio.close();
    };
  }, [audio]);

  function toggle() {
    writeStorage(KEY, on ? "off" : "on");
    audio.setOn(!on);
    setOn(!on);
  }

  return <SoundContext value={{ on, toggle, play: audio.play }}>{children}</SoundContext>;
}
