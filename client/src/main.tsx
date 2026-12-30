import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { App } from "./App";
import { createStore, type NetSocket } from "./net/store";
import "./styles.css";

// The store opens the socket when a room needs it, so an idle page lets a free host sleep.
// Same origin: the Vite dev server proxies /socket.io, and the Node server serves the build.
const store = createStore(io({ autoConnect: false }) as unknown as NetSocket);

// Text that changes its font would move, so wait for Nunito; but never long on a slow network.
const text = "Tiến Lên, đánh";
await Promise.race([
  document.fonts.load('1em "Nunito Variable"', text).catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 1500)),
]);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
