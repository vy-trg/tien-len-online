import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { App } from "./App";
import { createStore, type NetSocket } from "./net/store";
import "./styles.css";

// The store opens the socket when a room needs it, so an idle page lets a free host sleep.
// Same origin: the Vite dev server proxies /socket.io, and the Node server serves the build.
const store = createStore(io({ autoConnect: false }) as unknown as NetSocket);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
