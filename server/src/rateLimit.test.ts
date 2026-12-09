import { describe, expect, it } from "vitest";
import { TokenBucket } from "./rateLimit";

describe("TokenBucket", () => {
  it("allows 10 events at once, then refuses", () => {
    const b = new TokenBucket(10, 10, () => 0);
    for (let i = 0; i < 10; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
  });

  it("refills at 10 per second and never above capacity", () => {
    let t = 0;
    const b = new TokenBucket(10, 10, () => t);
    for (let i = 0; i < 10; i++) b.take();
    t = 200;
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    t = 60_000;
    for (let i = 0; i < 10; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
  });
});
