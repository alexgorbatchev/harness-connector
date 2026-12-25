import { BarChart3, Loader2, Plus, Trash2 } from "lucide-react";

import type { UsageLimits } from "@alexgorbatchev/harness-connector";

import type { ThreadSummary } from "../../shared/types";
import { cn } from "../lib/cn";
import { formatRelativeTime } from "../lib/formatUtils";
import { LimitBars } from "./LimitBars";
import { ProviderBadge } from "./ProviderBadge";
import { Icon } from "./Icon";

type SidebarProps = {
  threads: ThreadSummary[];
  activeThreadId: string | null;
  isUsageActive: boolean;
  limits: UsageLimits[];
  connection: "connecting" | "open" | "closed";
  now: number;
  onNavigate: (path: string) => void;
  onDeleteThread: (id: string) => void;
};

export function Sidebar({
  threads,
  activeThreadId,
  isUsageActive,
  limits,
  connection,
  now,
  onNavigate,
  onDeleteThread,
}: SidebarProps) {
  return (
    <aside data-testid="Sidebar" className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-sidebar">
      <header className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight">Connector Playground</span>
          <span
            data-testid="Sidebar--connection"
            title={`WebSocket ${connection}`}
            className={cn(
              "size-1.5 rounded-full",
              connection === "open" ? "bg-success" : connection === "connecting" ? "bg-warning" : "bg-danger",
            )}
          />
        </div>
      </header>
      <div className="px-3">
        <button
          type="button"
          data-testid="Sidebar--new-thread"
          onClick={() => onNavigate("/")}
          className="flex w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
        >
          <Icon icon={Plus} size="md" />
          New thread
          <kbd className="ml-auto font-mono text-[10px] text-muted-foreground">⌘⇧O</kbd>
        </button>
      </div>
      <nav aria-label="Threads" className="mt-4 flex min-h-0 flex-1 flex-col">
        <h2 className="px-4 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Threads</h2>
        <ul data-testid="Sidebar--threads" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {threads.length === 0 ? <li className="px-2 py-3 text-xs text-muted-foreground">No threads yet.</li> : null}
          {threads.map((thread) => (
            <li key={thread.id} className="group relative">
              <button
                type="button"
                aria-current={thread.id === activeThreadId ? "page" : undefined}
                onClick={() => onNavigate(`/t/${thread.id}`)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 pr-8 text-left text-sm transition-colors",
                  thread.id === activeThreadId ? "bg-accent text-foreground" : "text-foreground/85 hover:bg-muted",
                )}
              >
                <ProviderBadge provider={thread.provider} />
                <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                {thread.isRunning ? (
                  <Icon icon={Loader2} size="sm" tone="primary" isSpinning label="Running" />
                ) : (
                  <span className="shrink-0 text-[10px] text-muted-foreground group-hover:invisible">
                    {formatRelativeTime(thread.updatedAt, now)}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label={`Delete ${thread.title}`}
                onClick={() => onDeleteThread(thread.id)}
                className="absolute top-1/2 right-1.5 hidden -translate-y-1/2 rounded p-1 text-muted-foreground group-hover:block hover:bg-subtle hover:text-danger"
              >
                <Icon icon={Trash2} size="sm" />
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <footer className="border-t border-border p-3">
        <button
          type="button"
          data-testid="Sidebar--usage"
          aria-current={isUsageActive ? "page" : undefined}
          onClick={() => onNavigate("/usage")}
          className={cn(
            "flex w-full flex-col gap-2 rounded-md p-2 text-left transition-colors hover:bg-muted",
            isUsageActive ? "bg-accent" : "",
          )}
        >
          <span
            className={cn(
              "flex items-center gap-2 text-xs font-medium",
              isUsageActive ? "text-foreground/75" : "text-muted-foreground",
            )}
          >
            <Icon icon={BarChart3} size="sm" />
            Usage limits
          </span>
          {limits.length > 0 ? <LimitBars limits={limits} now={now} density="compact" /> : null}
        </button>
      </footer>
    </aside>
  );
}
