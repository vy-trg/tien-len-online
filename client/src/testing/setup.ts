import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no layout, so it does not implement this.
Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
