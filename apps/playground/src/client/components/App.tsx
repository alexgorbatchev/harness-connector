import { useEffect } from "react";

import { usePlaygroundState } from "../hooks/usePlaygroundState";
import { usePlaygroundStore } from "../hooks/usePlaygroundStore";
import { PlaygroundStoreContext } from "../lib/PlaygroundStoreContext";
import { useNow } from "../hooks/useNow";
import { useRoute } from "../hooks/useRoute";
import type { PlaygroundStore } from "../lib/playgroundStore";
import { ChatView } from "./ChatView";
import { NewThreadView } from "./NewThreadView";
import { Notice } from "./Notice";
import { Sidebar } from "./Sidebar";
import { UsageView } from "./UsageView";

type AppProps = {
  store: PlaygroundStore;
};

function Shell() {
  const state = usePlaygroundState();
  const { route, navigate } = useRoute();
  const now = useNow(15_000);
  const activeThreadId = route.name === "thread" ? route.id : null;
  const activeThread = state.threads.find((thread) => thread.id === activeThreadId);
  const providers = state.providers?.providers ?? [];
  const homeDirectory = state.providers?.defaultCwd ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        navigate("/");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  return (
    <div data-testid="Shell" className="flex h-full overflow-hidden">
      <PlaygroundSidebar
        activeThreadId={activeThreadId}
        isUsageActive={route.name === "usage"}
        now={now}
        navigate={navigate}
      />
      <main className="flex min-w-0 flex-1">
        {route.name === "usage" ? <UsageView limits={state.limits} limitErrors={state.limitErrors} now={now} /> : null}
        {route.name === "new" ? (
          <NewThreadView
            providers={providers}
            defaultCwd={state.providers?.defaultCwd ?? ""}
            isLoading={state.providers === null}
            onCreated={(id) => navigate(`/t/${id}`)}
          />
        ) : null}
        {route.name === "thread" && activeThread ? (
          <ChatView
            key={activeThread.id}
            thread={activeThread}
            view={state.views[activeThread.id]}
            models={providers.find((provider) => provider.provider === activeThread.provider)?.models ?? []}
            homeDirectory={homeDirectory}
            now={now}
          />
        ) : null}
        {route.name === "thread" && !activeThread && state.hasLoadedThreads ? (
          <p className="m-auto text-sm text-muted-foreground">Thread not found.</p>
        ) : null}
      </main>
      <PlaygroundNotice />
    </div>
  );
}

type PlaygroundSidebarProps = {
  activeThreadId: string | null;
  isUsageActive: boolean;
  now: number;
  navigate: (path: string) => void;
};

function PlaygroundSidebar({ activeThreadId, isUsageActive, now, navigate }: PlaygroundSidebarProps) {
  const state = usePlaygroundState();
  const store = usePlaygroundStore();
  return (
    <Sidebar
      threads={state.threads}
      activeThreadId={activeThreadId}
      isUsageActive={isUsageActive}
      limits={state.limits}
      connection={state.connection}
      now={now}
      onNavigate={navigate}
      onDeleteThread={(id) => {
        void store.deleteThread(id);
        if (id === activeThreadId) navigate("/");
      }}
    />
  );
}

function PlaygroundNotice() {
  const state = usePlaygroundState();
  const store = usePlaygroundStore();
  return state.notice ? <Notice message={state.notice} onDismiss={() => store.dismissNotice()} /> : null;
}

export function App({ store }: AppProps) {
  return (
    <PlaygroundStoreContext value={store}>
      <Shell />
    </PlaygroundStoreContext>
  );
}
