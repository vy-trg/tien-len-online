import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import css from "./styles.css?raw";

type Tokens = Record<string, string>;
const [lightCss = "", darkCss = ""] = [...css.matchAll(/:root \{([^}]*)\}/g)].map((m) => m[1]);
const read = (block: string): Tokens =>
  Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]));
const light = read(lightCss);
const themes = { light, dark: { ...light, ...read(darkCss) } };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = rgb(hex).map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const TEXT = [
  ["ink", "bg"],
  ["ink", "surface"],
  ["ink", "line"],
  ["ink", "danger-bg"],
  ["bg", "ink"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["danger", "bg"],
  ["danger", "surface"],
  ["accent-ink", "accent"],
  ["felt-ink", "felt"],
  ["felt-ink", "felt-deep"],
  ["felt-ink", "card-back"],
  ["warn", "warn-bg"],
  ["mini-ink", "mini"],
  ["mini-red", "mini"],
] as const;
const SHAPES = [
  ["ring", "bg"],
  ["ring", "line"],
  ["ring", "surface"],
  ["focus", "bg"],
  ["focus", "surface"],
  ["control", "bg"],
  ["control", "surface"],
  ["felt-ink", "felt"],
] as const;

describe.each(["light", "dark"] as const)("the %s colours", (theme) => {
  const tokens = themes[theme];
  it.each(TEXT)("text: %s on %s", (text, background) => {
    expect(contrast(tokens[text]!, tokens[background]!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(SHAPES)("shapes: %s on %s", (shape, background) => {
    expect(contrast(tokens[shape]!, tokens[background]!)).toBeGreaterThanOrEqual(3);
  });
});

it("has no green or teal left, also not in the page's own markup", () => {
  const cool = [...(css + html).matchAll(/(?:#|%23)([0-9a-f]{6})\b/gi)]
    .map((m) => `#${m[1]}`)
    .filter((hex) => {
      const [r = 0, g = 0, b = 0] = rgb(hex);
      return Math.max(g, b) > r;
    });
  expect(cool).toEqual([]);
});
