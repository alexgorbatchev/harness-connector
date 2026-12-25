import { expect, test } from "bun:test";
import { renderHook } from "@testing-library/react";

import { withStore } from "./helpers";
import { usePlaygroundStore } from "../usePlaygroundStore";
import { PlaygroundStore } from "../../lib/playgroundStore";

test("returns the exact store supplied by the nearest provider", () => {
  const outer = new PlaygroundStore();
  const inner = new PlaygroundStore();
  const { result } = renderHook(usePlaygroundStore, { wrapper: withStore(inner, outer) });
  expect(result.current).toBe(inner);
});
