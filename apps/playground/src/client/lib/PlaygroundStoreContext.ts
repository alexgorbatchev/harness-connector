import { createContext } from "react";

import type { PlaygroundStore } from "./playgroundStore";

export const PlaygroundStoreContext = createContext<PlaygroundStore | null>(null);
