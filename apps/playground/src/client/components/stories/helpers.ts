import { fn } from "storybook/test";

import { PlaygroundStore } from "../../lib/playgroundStore";
import { fixture_limits, fixture_providers, fixture_thread, fixture_view } from "./fixtures";

export function createStoryStore() {
  const store = new PlaygroundStore();
  const snapshot = {
    ...store.getSnapshot(),
    connection: "open" as const,
    hasLoadedThreads: true,
    threads: [fixture_thread],
    views: { [fixture_thread.id]: fixture_view },
    providers: { providers: fixture_providers, defaultCwd: fixture_thread.cwd },
    limits: fixture_limits,
  };
  return Object.assign(store, {
    getSnapshot: () => snapshot,
    loadThread: fn<PlaygroundStore["loadThread"]>().mockResolvedValue(undefined),
    refreshProviders: fn<PlaygroundStore["refreshProviders"]>().mockResolvedValue(undefined),
    refreshLimits: fn<PlaygroundStore["refreshLimits"]>().mockResolvedValue(undefined),
    createThread: fn<PlaygroundStore["createThread"]>().mockResolvedValue(fixture_thread.id),
    sendMessage: fn<PlaygroundStore["sendMessage"]>().mockResolvedValue(undefined),
    deleteThread: fn<PlaygroundStore["deleteThread"]>().mockResolvedValue(undefined),
    updateThread: fn<PlaygroundStore["updateThread"]>().mockResolvedValue(undefined),
  });
}
