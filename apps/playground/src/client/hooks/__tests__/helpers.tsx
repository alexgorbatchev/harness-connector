import { afterEach } from "bun:test";
import type { PropsWithChildren } from "react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup } from "@testing-library/react";

import { PlaygroundStoreContext } from "../../lib/PlaygroundStoreContext";
import type { PlaygroundStore } from "../../lib/playgroundStore";

if (typeof document === "undefined") GlobalRegistrator.register({ url: "http://localhost" });
afterEach(cleanup);

export function withStore(store: PlaygroundStore, outerStore: PlaygroundStore = store) {
  return function StoreWrapper({ children }: PropsWithChildren) {
    return (
      <PlaygroundStoreContext value={outerStore}>
        <PlaygroundStoreContext value={store}>{children}</PlaygroundStoreContext>
      </PlaygroundStoreContext>
    );
  };
}
