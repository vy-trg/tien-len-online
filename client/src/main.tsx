import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { App } from "./App";
import { createStore, type NetSocket } from "./net/store";
import "./styles.css";

// Same origin: the Vite dev server proxies /socket.io, and the Node server serves the build.
const store = createStore(io() as unknown as NetSocket);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
