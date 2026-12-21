import { useSyncExternalStore } from "react";
import type { ClientState, Store } from "./store";

export const useStoreState = (store: Store): ClientState =>
  useSyncExternalStore(store.subscribe, store.getState);
