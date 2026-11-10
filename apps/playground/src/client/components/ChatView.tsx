import { Folder, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import type { ModelOption } from "@alexgorbatchev/harness-connector";

import type { ThreadSummary, ThreadView } from "../../shared/types";
import { usePlaygroundStore } from "../hooks/usePlaygroundStore";
import { useStickToBottom } from "../hooks/useStickToBottom";
import { formatCost, shortenPath } from "../lib/formatUtils";
import { ApprovalPanel } from "./ApprovalPanel";
import { InputRequestPanel } from "./InputRequestPanel";
import { UrlWaitBanner } from "./UrlWaitBanner";
import { Composer } from "./Composer";
import { ProviderBadge } from "./ProviderBadge";
import { Timeline } from "./Timeline";
import { Icon } from "./Icon";

type ChatViewProps = {
  thread: ThreadSummary;
  view: ThreadView | undefined;
  models: ModelOption[];
  homeDirectory: string | null;
  now: number;
};

export function ChatView({ thread, view, models, homeDirectory, now }: ChatViewProps) {
  const store = usePlaygroundStore();
  const scrollRef = useStickToBottom(view);
  useEffect(() => {
    void store.loadThread(thread.id);
  }, [store, thread.id]);
  const approval = view?.approvals[0];
  const inputRequest = view?.inputs[0];
  const [dismissedWaits, setDismissedWaits] = useState<string[]>([]);
  const urlWaits = (view?.urlWaits ?? []).filter((wait) => !dismissedWaits.includes(wait.requestId));
  const isRunning = view?.isRunning ?? thread.isRunning;

  return (
    <section data-testid="ChatView" className="flex h-full min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-5">
        <ProviderBadge provider={thread.provider} size="md" />
        <h1 className="min-w-0 truncate text-sm font-medium">{thread.title}</h1>
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          {view?.model ?? thread.model ?? "default"}
        </span>
        <span className="ml-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={thread.cwd}>
          <Icon icon={Folder} size="sm" />
          <span className="truncate font-mono">{shortenPath(thread.cwd, homeDirectory)}</span>
        </span>
        {thread.costUsd > 0 ? (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatCost(thread.costUsd)}</span>
        ) : null}
      </header>
      <div ref={scrollRef} data-testid="ChatView--scroll" className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pt-8 pb-10">
          {view ? (
            <Timeline view={view} now={now} />
          ) : (
            <div className="flex justify-center py-20 text-muted-foreground">
              <Icon icon={Loader2} size="lg" isSpinning />
            </div>
          )}
        </div>
      </div>
      <footer className="shrink-0 px-6 pb-5">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {urlWaits.map((wait) => (
            <UrlWaitBanner
              key={wait.requestId}
              wait={wait}
              onDismiss={() => setDismissedWaits((current) => [...current, wait.requestId])}
            />
          ))}
          {inputRequest ? (
            <InputRequestPanel
              key={inputRequest.requestId}
              request={inputRequest}
              remaining={view?.inputs.length ?? 0}
              onRespond={(response) => void store.respondToInput(thread.id, inputRequest.requestId, response)}
            />
          ) : null}
          {approval ? (
            <ApprovalPanel
              request={approval}
              remaining={view?.approvals.length ?? 0}
              onDecision={(decision) => void store.respondToApproval(thread.id, approval.requestId, decision)}
            />
          ) : null}
          <Composer
            models={models}
            model={thread.model}
            effort={thread.effort}
            permissionMode={thread.permissionMode}
            isRunning={isRunning}
            isDisabled={false}
            contextTokens={view?.tokens?.contextTokens ?? null}
            contextWindow={view?.tokens?.contextWindow ?? null}
            placeholder={isRunning ? "Steer the running turn, or press stop" : "Ask for follow-up changes"}
            onModelChange={(model) => void store.updateThread(thread.id, { model })}
            onEffortChange={(effort) => void store.updateThread(thread.id, { effort })}
            onPermissionModeChange={(permissionMode) => void store.updateThread(thread.id, { permissionMode })}
            onSend={(text) => store.sendMessage(thread.id, text)}
            onStop={() => void store.interrupt(thread.id)}
          />
        </div>
      </footer>
    </section>
  );
}
