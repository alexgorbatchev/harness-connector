import { useSyncExternalStore } from "react";

import type { PlaygroundState } from "../lib/playgroundStore";
import { usePlaygroundStore } from "./usePlaygroundStore";

export function usePlaygroundState(): PlaygroundState {
  const store = usePlaygroundStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
