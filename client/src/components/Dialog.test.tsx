import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18nContext";
import { useLeaveDialog } from "./Leave";

function Screen({ onLeave }: { onLeave: () => void }) {
  const leave = useLeaveDialog("lobby", onLeave);
  return (
    <>
      <button type="button" onClick={leave.open}>
        Open
      </button>
      {leave.dialog}
    </>
  );
}

function setup() {
  const onLeave = vi.fn();
  render(
    <I18nProvider initial="en">
      <Screen onLeave={onLeave} />
    </I18nProvider>,
  );
  const opener = screen.getByRole("button", { name: "Open" });
  // Safari does not focus a button on click, so the test does not either.
  fireEvent.click(opener);
  return { onLeave, opener };
}
const button = (name: string) => screen.getByRole("button", { name });

describe("leave dialog", () => {
  it("is a labelled modal and starts on Stay", () => {
    setup();
    const dialog = screen.getByRole("dialog", { name: "Leave this room?" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(button("Stay"));
  });

  it("keeps Tab and Shift+Tab inside", () => {
    setup();
    button("Leave").focus();
    fireEvent.keyDown(button("Leave"), { key: "Tab" });
    expect(document.activeElement).toBe(button("Stay"));
    fireEvent.keyDown(button("Stay"), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(button("Leave"));
  });

  it.each(["Escape", "Stay"])("closes with %s, without leaving, and focus returns", (how) => {
    const { onLeave, opener } = setup();
    if (how === "Escape") fireEvent.keyDown(button("Stay"), { key: "Escape" });
    else fireEvent.click(button("Stay"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onLeave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
  });

  it("leaves with Leave", () => {
    const { onLeave } = setup();
    fireEvent.click(button("Leave"));
    expect(onLeave).toHaveBeenCalledOnce();
  });
});
