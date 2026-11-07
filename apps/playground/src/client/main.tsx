import { createRoot } from "react-dom/client";

import { App } from "./components/App";
import { PlaygroundStore } from "./lib/playgroundStore";

const store = new PlaygroundStore();
store.start();

const root = createRoot(document.getElementById("root") ?? document.body);
root.render(<App store={store} />);
