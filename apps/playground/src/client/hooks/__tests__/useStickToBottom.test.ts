import { expect, test } from "bun:test";
import { useLayoutEffect } from "react";
import { fireEvent, renderHook } from "@testing-library/react";

import "./helpers";
import { useStickToBottom } from "../useStickToBottom";

test("follows new content while pinned and preserves an older scroll position", () => {
  const box = document.createElement("div");
  Object.defineProperties(box, {
    clientHeight: { value: 300 },
    scrollHeight: { configurable: true, value: 1000 },
  });
  const { rerender } = renderHook(
    (update: number) => {
      const ref = useStickToBottom(update);
      useLayoutEffect(() => {
        ref.current = box;
      }, [ref]);
    },
    { initialProps: 0 },
  );
  expect(box.scrollTop).toBe(1000);

  box.scrollTop = 100;
  fireEvent.scroll(box);
  Object.defineProperty(box, "scrollHeight", { value: 1200 });
  rerender(2);
  expect(box.scrollTop).toBe(100);

  box.scrollTop = 900;
  fireEvent.scroll(box);
  Object.defineProperty(box, "scrollHeight", { value: 1300 });
  rerender(3);
  expect(box.scrollTop).toBe(1300);
});
