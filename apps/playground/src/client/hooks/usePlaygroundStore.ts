import { useContext } from "react";

import { PlaygroundStoreContext } from "../lib/PlaygroundStoreContext";
import type { PlaygroundStore } from "../lib/playgroundStore";

export function usePlaygroundStore(): PlaygroundStore {
  const store = useContext(PlaygroundStoreContext);
  if (!store) throw new Error("usePlaygroundStore must be used inside PlaygroundStoreContext.");
  return store;
}
