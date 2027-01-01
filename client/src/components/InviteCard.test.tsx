import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import jsQR from "jsqr";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import css from "../styles.css?raw";
import { InviteCard, InviteMore } from "./InviteCard";
import { QrCode } from "./QrCode";

const show = (ui: React.ReactElement, lang: Lang = "en") =>
  render(<I18nProvider initial={lang}>{ui}</I18nProvider>);

/** The svg as a camera would see it: which modules are dark, from the shapes that are drawn. */
function modulesOf(svg: Element) {
  const [, , width = 0, height = 0] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  const dark = new Set<number>();
  for (const [, x, y] of svg
    .querySelector("path")!
    .getAttribute("d")!
    .matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    dark.add(Number(y) * width + Number(x));
  }
  return { width, height, dark };
}

function decode(svg: Element): string | undefined {
  const SCALE = 4;
  const { width, height, dark } = modulesOf(svg);
  const pixels = new Uint8ClampedArray(width * height * SCALE * SCALE * 4).fill(255);
  for (let i = 0; i < pixels.length / 4; i++) {
    const x = Math.floor((i % (width * SCALE)) / SCALE);
    const y = Math.floor(i / (width * SCALE) / SCALE);
    if (dark.has(y * width + x)) pixels.fill(0, i * 4, i * 4 + 3);
  }
  return jsQR(pixels, width * SCALE, height * SCALE, { inversionAttempts: "dontInvert" })?.data;
}

afterEach(() => vi.unstubAllGlobals());

describe("the QR code", () => {
  it("holds the same link as Share", async () => {
    const shared = vi.fn<(data: ShareData) => Promise<void>>(async () => undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share: shared }));
    show(<InviteCard code="K7PMX" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Share" })));
    const { url } = shared.mock.calls[0]![0];
    expect(url).toBe(`${location.origin}/?room=K7PMX`);
    expect(decode(screen.getByRole("img", { name: "QR code to join room K7PMX" }))).toBe(url);
  });

  it.each([
    "http://192.168.1.20:3200/?room=ABCDE",
    "https://tien-len-online.onrender.com/?room=Z9Y8X",
    `https://${"a-long-name-".repeat(5)}x.example.com/?room=22222`,
  ])("can be read back: %s", (link) => {
    show(<QrCode text={link} label="qr" />);
    expect(decode(screen.getByRole("img"))).toBe(link);
  });

  it("has 4 light modules on every side", () => {
    show(<QrCode text="http://localhost/?room=ABCDE" label="qr" />);
    const { width, height, dark } = modulesOf(screen.getByRole("img"));
    const xs = [...dark].map((i) => i % width);
    const ys = [...dark].map((i) => Math.floor(i / width));
    expect([Math.min(...xs), Math.min(...ys)]).toEqual([4, 4]);
    expect([Math.max(...xs), Math.max(...ys)]).toEqual([width - 5, height - 5]);
  });

  it("is black on white in both colour modes, with a size of its own for Safari", () => {
    expect(css).toMatch(/\n\.qr rect \{\s*fill: #fff;/);
    expect(css).toMatch(/\n\.qr path \{\s*fill: #000;/);
    expect(css).toMatch(/--qr: clamp\(10rem,/);
    expect(css).toMatch(/\n\.qr \{[^}]*width: var\(--qr\);\s*height: var\(--qr\);/);
    show(<QrCode text="x" label="qr" />);
    const svg = screen.getByRole("img");
    expect(Number(svg.getAttribute("width"))).toBeGreaterThanOrEqual(150);
    expect(svg.getAttribute("height")).toBe(svg.getAttribute("width"));
  });
});

describe("the invite card", () => {
  it("copies the code and says so", async () => {
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator), { clipboard: { writeText: async () => undefined } }),
    );
    show(<InviteCard code="K7PMX" />, "vi");
    fireEvent.click(screen.getByRole("button", { name: "Sao chép" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Đã sao chép"));
    expect(screen.getByText("Quét để vào phòng")).toBeTruthy();
  });

  it("in a full room there is nothing to scan", () => {
    show(<InviteMore code="K7PMX" full />);
    expect(screen.getByText("The room is full: four people are here.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
