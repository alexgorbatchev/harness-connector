import { useCallback, useEffect, useRef, type RefObject } from "react";

const THRESHOLD_PX = 120;

/** Keeps a scroll container pinned to the bottom while content grows, unless the user scrolled up. */
export function useStickToBottom(dependency: unknown): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null);
  const isPinned = useRef(true);
  const onScroll = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < THRESHOLD_PX;
  }, []);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [onScroll]);
  useEffect(() => {
    const element = ref.current;
    if (element && isPinned.current) element.scrollTop = element.scrollHeight;
  }, [dependency]);
  return ref;
}
