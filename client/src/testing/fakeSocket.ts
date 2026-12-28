import type { NetSocket } from "../net/store";

export type Ack = { ok: boolean; code?: string; [key: string]: unknown };

export class FakeSocket implements NetSocket {
  connected = false;
  connectCalls = 0;
  disconnectCalls = 0;
  emitted: { event: string; payload: unknown }[] = [];
  /** Per event: what the server answers, "timeout" for no answer, or "later" to answer by hand. */
  answers: Record<string, Ack | "timeout" | "later" | ((payload: unknown) => Ack)> = {};
  /** The answers held back, oldest first; each says ok. */
  later: (() => void)[] = [];
  private handlers = new Map<string, ((...args: never[]) => void)[]>();

  on(event: string, listener: (...args: never[]) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), listener]);
    return this;
  }
  connect() {
    this.connectCalls++;
    return this;
  }
  /** Like socket.io: stops reconnecting, and only a live connection fires "disconnect". */
  disconnect() {
    this.disconnectCalls++;
    if (this.connected) this.dropNow("io client disconnect");
    return this;
  }
  timeout() {
    return {
      emit: (event: string, payload: unknown, cb: (err: Error | null, res?: Ack) => void) => {
        this.emitted.push({ event, payload });
        const answer = this.answers[event] ?? { ok: true };
        if (answer === "later") return void this.later.push(() => cb(null, { ok: true }));
        if (answer === "timeout") return cb(new Error("timeout"));
        cb(null, typeof answer === "function" ? answer(payload) : answer);
      },
    };
  }
  fire(event: string, ...args: unknown[]) {
    for (const h of this.handlers.get(event) ?? []) (h as (...a: unknown[]) => void)(...args);
  }
  connectNow() {
    this.connected = true;
    this.fire("connect");
  }
  dropNow(reason = "transport close") {
    this.connected = false;
    this.fire("disconnect", reason);
  }
  eventsOf(event: string) {
    return this.emitted.filter((e) => e.event === event);
  }
}
