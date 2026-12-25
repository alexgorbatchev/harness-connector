import { expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";

import "./helpers";
import { useRoute } from "../useRoute";

test("navigates to an encoded thread and follows history changes", () => {
  const originalPath = location.pathname;
  try {
    history.replaceState(null, "", "/");
    const { result } = renderHook(useRoute);
    expect(result.current.route).toEqual({ name: "new" });
    act(() => result.current.navigate("/t/example%20id"));
    expect(location.pathname).toBe("/t/example%20id");
    expect(result.current.route).toEqual({ name: "thread", id: "example id" });
    act(() => {
      history.replaceState(null, "", "/usage");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.route).toEqual({ name: "usage" });
  } finally {
    history.replaceState(null, "", originalPath);
  }
});
