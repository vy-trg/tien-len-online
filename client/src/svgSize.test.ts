import { expect, it } from "vitest";
import css from "./styles.css?raw";

/** The declarations of the rule with exactly this selector. */
function rule(selector: string): Record<string, string> {
  const body = css.split(`\n${selector} {`)[1]?.split("}")[0];
  if (body === undefined) throw new Error(`No rule for ${selector}`);
  const lines = [...body.matchAll(/^\s*([\w-]+): ([^;]+);/gm)];
  return Object.fromEntries(lines.map(([, name, value]) => [name, value]));
}

// Safari does not stretch an svg or img between two insets, and Chrome does not show the mistake.
it("the ring of the turn is as large as the circle and in its middle", () => {
  const ring = rule(".ring");
  expect(ring).toMatchObject({
    position: "absolute",
    top: "50%",
    left: "50%",
    width: "var(--avatar)",
    height: "var(--avatar)",
    transform: "translate(-50%, -50%) rotate(-90deg)",
  });
  expect(ring.inset).toBeUndefined();
  expect(rule(".avatar")).toMatchObject({ width: "var(--avatar)", height: "var(--avatar)" });
});

it("the other svgs and images with an absolute place have a size too", () => {
  expect(rule(".ring-warning").width).toBeTruthy();
  expect(rule(".flight > *")).toMatchObject({ width: "100%", height: "100%" });
});
