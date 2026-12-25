import { expect, jest, spyOn, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";

import "./helpers";
import { useNow } from "../useNow";

test("updates on the configured interval and stops when unmounted", () => {
  jest.useFakeTimers({ now: 1000 });
  const clearIntervalSpy = spyOn(globalThis, "clearInterval");
  try {
    const { result, unmount } = renderHook(() => useNow(50));
    expect(result.current).toBe(1000);
    act(() => {
      jest.advanceTimersByTime(49);
    });
    expect(result.current).toBe(1000);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current).toBe(1050);
    unmount();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  } finally {
    clearIntervalSpy.mockRestore();
    jest.useRealTimers();
  }
});
