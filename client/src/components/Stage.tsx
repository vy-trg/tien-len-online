import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  tableDirection,
  type Device,
  type Direction,
  type TableDirection,
} from "../game/direction";
import { ConnectionBanner, Toast, type Connection } from "./Common";
import { readStorage, writeStorage } from "../storage";

const KEY = "tienlen.direction";

interface Notices {
  connection: Connection | null;
  /** News for a moment. */
  toast: string | null;
}

/** Each screen puts the notices where they cover nothing important. */
interface StageValue extends TableDirection, Notices {
  toggle(): void;
}

export const StageContext = createContext<StageValue>({
  layout: "landscape",
  rotated: false,
  canSwitch: false,
  toggle: () => undefined,
  connection: null,
  toast: null,
});

export const useStage = () => useContext(StageContext);

/** For screens without a place of their own for them. */
export function Notices() {
  const { connection, toast } = useStage();
  return (
    <>
      <ConnectionBanner connection={connection} />
      {toast && <Toast>{toast}</Toast>}
    </>
  );
}

const readDevice = (): Device => ({
  touch: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
  shortSide: Math.min(screen.width, screen.height),
  wide: innerWidth > innerHeight,
});

/** The whole screen for the table and everything opened from it, turned if needed. */
export function Stage({ connection, toast, children }: Notices & { children: ReactNode }) {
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
    <StageContext value={{ ...direction, toggle, connection, toast }}>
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
