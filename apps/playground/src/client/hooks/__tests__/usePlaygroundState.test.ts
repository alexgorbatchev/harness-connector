import { expect, spyOn, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";

import { withStore } from "./helpers";
import { usePlaygroundState } from "../usePlaygroundState";
import { playgroundApi } from "../../lib/playgroundApi";
import { PlaygroundStore } from "../../lib/playgroundStore";

test("returns the current snapshot and rerenders on store updates", async () => {
  const store = new PlaygroundStore();
  const listThreads = spyOn(playgroundApi, "threads").mockResolvedValue({ threads: [] });
  try {
    const { result } = renderHook(usePlaygroundState, { wrapper: withStore(store) });
    expect(result.current.hasLoadedThreads).toBe(false);
    await act(() => store.refreshThreads());
    expect(result.current.hasLoadedThreads).toBe(true);
    expect(result.current).toBe(store.getSnapshot());
  } finally {
    listThreads.mockRestore();
  }
});
