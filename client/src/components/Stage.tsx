import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  tableDirection,
  type Device,
  type Direction,
  type TableDirection,
} from "../game/direction";
import { readStorage, writeStorage } from "../storage";

const KEY = "tienlen.direction";

interface StageValue extends TableDirection {
  toggle(): void;
  /** The connection banner and toasts. The screen puts them where they cover nothing important. */
  notices: ReactNode;
}

export const StageContext = createContext<StageValue>({
  layout: "landscape",
  rotated: false,
  canSwitch: false,
  toggle: () => undefined,
  notices: null,
});

export const useStage = () => useContext(StageContext);

const readDevice = (): Device => ({
  touch: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
  shortSide: Math.min(screen.width, screen.height),
  wide: innerWidth > innerHeight,
});

/** The whole screen for the table and everything opened from it, turned if needed. */
export function Stage({ notices, children }: { notices?: ReactNode; children: ReactNode }) {
  const [device, setDevice] = useState(readDevice);
  const [saved, setSaved] = useState<Direction>(() =>
    readStorage(KEY) === "portrait" ? "portrait" : "landscape",
  );
  useEffect(() => {
    const update = () => setDevice(readDevice());
    update();
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, []);

  const direction = tableDirection(device, saved);
  function toggle() {
    const next = saved === "landscape" ? "portrait" : "landscape";
    writeStorage(KEY, next);
    setSaved(next);
  }

  return (
    <StageContext value={{ ...direction, toggle, notices }}>
      <div
        className="stage"
        data-layout={direction.layout}
        data-rotated={direction.rotated || undefined}
      >
        {children}
      </div>
    </StageContext>
  );
}
