import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudio } from "./audio";
import { FakeAudioContext } from "./testing/fakeAudio";

beforeEach(() => {
  FakeAudioContext.made = [];
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const only = () => FakeAudioContext.made[0]!;
const started = () => only().of("source").length;

describe("createAudio", () => {
  it("makes one context, on the first tap only", () => {
    const audio = createAudio(true);
    audio.play([{ sound: "clear" }]);
    expect(FakeAudioContext.made).toHaveLength(0);
    audio.unlock();
    audio.unlock();
    expect(FakeAudioContext.made).toHaveLength(1);
    only().run();
    expect(started()).toBe(0);
  });

  it("does not lose the sound of the tap that unlocks, and starts it once", async () => {
    const audio = createAudio(true);
    audio.unlock();
    audio.play([{ sound: "clear" }]);
    expect(started()).toBe(0);
    vi.advanceTimersByTime(300);
    only().run();
    await Promise.resolve();
    expect(started()).toBe(1);
  });

  it("drops what waited too long, or was stopped while it waited", () => {
    const audio = createAudio(true);
    audio.unlock();
    audio.play([{ sound: "clear" }]);
    vi.advanceTimersByTime(1500);
    audio.play([{ sound: "clear" }])();
    only().run();
    expect(started()).toBe(0);
  });

  it("goes through a gain of 0.6 and a compressor at -10 dB", () => {
    const audio = createAudio(true);
    audio.unlock();
    only().run();
    audio.play([{ sound: "clear" }]);
    const [compressor] = only().of("compressor");
    expect(compressor!.threshold.value).toBe(-10);
    expect(compressor!.connect).toHaveBeenCalledWith(only().destination);
    const master = only().nodes.find((n) => n.kind === "gain") as { gain: { value: number } };
    expect(master.gain.value).toBe(0.6);
  });

  it("turning it off silences what plays, and what comes until it is on again", () => {
    const audio = createAudio(true);
    audio.unlock();
    only().run();
    audio.play([{ sound: "clear" }]);
    audio.setOn(false);
    expect(only().of("compressor")[0]!.disconnect).toHaveBeenCalled();
    audio.play([{ sound: "clear" }]);
    expect(started()).toBe(1);
    audio.setOn(true);
    audio.play([{ sound: "clear" }]);
    expect(started()).toBe(2);
  });

  it("resumes after iOS interrupted it, on the next tap", () => {
    const audio = createAudio(true);
    audio.unlock();
    only().run();
    audio.unlock();
    expect(only().resumes).toBe(1);
    only().state = "interrupted";
    audio.unlock();
    expect(only().resumes).toBe(2);
  });

  it("does nothing without Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    const audio = createAudio(true);
    audio.unlock();
    expect(() => audio.play([{ sound: "win" }])()).not.toThrow();
  });
});
