// Plays one full 4-player game against a running server (npm run dev). Starts nothing itself.
import { io, type Socket } from "socket.io-client";
import { attachBot } from "../server/src/testing/bot";

const URL = process.env.SMOKE_URL ?? "http://localhost:3000";
const names = ["Host", "Ann", "Bao", "Chi"];

const ack = <T>(socket: Socket, event: string, payload?: unknown) =>
  socket.timeout(5000).emitWithAck(event, payload) as Promise<{ ok: boolean; code?: string } & T>;

const sockets = names.map(() => io(URL, { transports: ["websocket"], forceNew: true }));
const log = (who: string, text: string) => console.log(`[${who.padEnd(4)}] ${text}`);

try {
  const host = await ack<{ code: string }>(sockets[0] as Socket, "room:create", { name: "Host" });
  if (!host.ok) throw new Error(`create failed: ${host.code}`);
  log("Host", `created room ${host.code}`);

  let finished: number[] | undefined;
  sockets.forEach((socket, i) => {
    const who = names[i] as string;
    socket.on("state", (v) => {
      if (v.phase === "playing" && v.whoseTurn === v.seat) {
        log(
          who,
          `my turn; hand ${v.hand.length}, table ${v.table ? v.table.cards.length + " card(s)" : "empty"}`,
        );
      }
      if (v.phase === "finished") finished = v.finishOrder;
    });
    socket.on("error", (e) => log(who, `ERROR ${e.code}`));
    attachBot(socket, 100);
  });

  for (let i = 1; i < sockets.length; i++) {
    const res = await ack<{ seat: number }>(sockets[i] as Socket, "room:join", {
      code: host.code,
      name: names[i],
    });
    if (!res.ok) throw new Error(`join failed: ${res.code}`);
    log(names[i] as string, `joined as seat ${res.seat}`);
  }

  const start = await ack(sockets[0] as Socket, "game:start");
  if (!start.ok) throw new Error(`start failed: ${start.code}`);
  log("Host", "started the game");

  const deadline = Date.now() + 60_000;
  while (!finished) {
    if (Date.now() > deadline) throw new Error("game did not finish within 60s");
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log("\nFinish order (seat numbers, 1st to 4th):", finished.join(" > "));
  console.log(finished.map((seat, place) => `${place + 1}. ${names[seat]}`).join("\n"));
} finally {
  for (const s of sockets) s.disconnect();
}
