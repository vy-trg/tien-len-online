import { describe, expect, it } from "vitest";
import { tableDirection, type Device } from "./direction";

const phone: Device = { touch: true, shortSide: 390, wide: false };
const direction = (device: Device, saved: "landscape" | "portrait" = "landscape") => {
  const { layout, rotated, canSwitch } = tableDirection(device, saved);
  return [layout, rotated ? "rotated" : "as held", canSwitch ? "button" : "no button"].join(", ");
};

describe("the direction of the table", () => {
  it("is landscape on an upright phone, by turning the table, until the player switches", () => {
    expect(direction(phone)).toBe("landscape, rotated, button");
    expect(direction(phone, "portrait")).toBe("portrait, as held, button");
  });

  it("is landscape on a phone held sideways, whatever was chosen", () => {
    const sideways = { ...phone, wide: true };
    expect(direction(sideways)).toBe("landscape, as held, no button");
    expect(direction(sideways, "portrait")).toBe("landscape, as held, no button");
  });

  it("follows how a tablet is held; from 600px a touch screen is a tablet", () => {
    const tablet = { ...phone, shortSide: 600 };
    expect(direction(tablet)).toBe("portrait, as held, no button");
    expect(direction({ ...tablet, wide: true }, "portrait")).toBe("landscape, as held, no button");
    expect(direction({ ...tablet, shortSide: 599 })).toBe("landscape, rotated, button");
  });

  it("is always landscape on a computer, also in a tall window", () => {
    const computer = { touch: false, shortSide: 390, wide: false };
    expect(direction(computer, "portrait")).toBe("landscape, as held, no button");
  });
});
