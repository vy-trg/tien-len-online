export type Direction = "landscape" | "portrait";

export interface Device {
  /** The main pointer is a finger, not a mouse. */
  touch: boolean;
  /** The shorter side of the screen in px, however it is held. */
  shortSide: number;
  /** The window is wider than high right now. */
  wide: boolean;
}

export interface TableDirection {
  layout: Direction;
  /** The table is turned a quarter clockwise, for a phone held upright. */
  rotated: boolean;
  /** Whether switching would change anything here. */
  canSwitch: boolean;
}

/** Touch screens from this size are tablets. */
const TABLET = 600;

export function tableDirection(device: Device, saved: Direction): TableDirection {
  const { touch, shortSide, wide } = device;
  const asHeld = { rotated: false, canSwitch: false };
  if (!touch) return { layout: "landscape", ...asHeld };
  if (shortSide >= TABLET) return { layout: wide ? "landscape" : "portrait", ...asHeld };
  if (wide) return { layout: "landscape", ...asHeld };
  return { layout: saved, rotated: saved === "landscape", canSwitch: true };
}
