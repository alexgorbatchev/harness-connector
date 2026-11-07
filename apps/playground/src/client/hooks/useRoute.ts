import { useCallback, useEffect, useState } from "react";

export type Route = { name: "new" } | { name: "thread"; id: string } | { name: "usage" };

function parseRoute(pathname: string): Route {
  const threadMatch = /^\/t\/([^/]+)/.exec(pathname);
  if (threadMatch?.[1]) return { name: "thread", id: decodeURIComponent(threadMatch[1]) };
  if (pathname.startsWith("/usage")) return { name: "usage" };
  return { name: "new" };
}

export type RouteControls = {
  route: Route;
  navigate: (path: string) => void;
};

export function useRoute(): RouteControls {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.pathname));
  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const navigate = useCallback((path: string) => {
    if (path !== location.pathname) history.pushState(null, "", path);
    setRoute(parseRoute(path));
  }, []);
  return { route, navigate };
}
