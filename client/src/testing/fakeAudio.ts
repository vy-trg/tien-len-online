import { vi } from "vitest";

/** Records which sounds start, and can hold back resume() like a browser does. */
export class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  state = "suspended";
  currentTime = 0;
  sampleRate = 100;
  destination = { name: "destination" };
  onstatechange: (() => void) | null = null;
  resumes = 0;
  nodes: Record<string, unknown>[] = [];
  private resolvers: (() => void)[] = [];

  constructor() {
    FakeAudioContext.made.push(this);
  }
  resume() {
    this.resumes++;
    return new Promise<void>((resolve) => this.resolvers.push(resolve));
  }
  /** The browser allows the sound. */
  run() {
    this.state = "running";
    this.onstatechange?.();
    for (const resolve of this.resolvers.splice(0)) resolve();
  }
  close() {
    return Promise.resolve();
  }
  private node(kind: string) {
    const param = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const node = {
      kind,
      gain: param(),
      frequency: param(),
      Q: param(),
      threshold: param(),
      connect: vi.fn((to: unknown) => to),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.nodes.push(node);
    return node;
  }
  createGain = () => this.node("gain");
  createOscillator = () => this.node("oscillator");
  createBiquadFilter = () => this.node("filter");
  createBufferSource = () => this.node("source");
  createDynamicsCompressor = () => this.node("compressor");
  createBuffer = (_: number, samples: number) => ({
    getChannelData: () => new Float32Array(samples),
  });
  of = (kind: string) =>
    this.nodes.filter((n) => n.kind === kind) as ReturnType<FakeAudioContext["node"]>[];
}
